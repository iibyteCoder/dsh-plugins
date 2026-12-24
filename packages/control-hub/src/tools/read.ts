/**
 * Read-only tools: `session_list` and `session_get`.
 *
 * Both honour the configured read `scope` and the global allow/deny filters;
 * `session_list` additionally uses the configured `limit` and default `status`,
 * and `session_get` the configured `recent` count. A session outside the read
 * policy is reported as `SCOPE_DENIED` instead of being rendered.
 *
 * The parameters are declared once, as a `defineTool` property map: the host
 * compiles the JSON Schema from it and validates every call before the body
 * runs, so the accepted `status` values come from the enum below instead of
 * from a hand-written branch that would have to agree with it.
 */
import {
  defineTool,
  type InferArgs,
  type ParameterSchemaSpec,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings, ResolvedToolPolicy, SettingsReader } from '../config/resolve.js'
import {
  EMPTY_CELL,
  renderSessionDetail,
  renderSessionList,
  renderWorkspaceCell,
} from '../format/renders.js'
import { readOwnerIndex } from '../host/owner-index.js'
import { currentPresetOf } from '../host/permission.js'
import {
  sessionCwd,
  sessionIdOf,
  sessionModel,
  sessionTitle,
  sessionUpdatedAt,
} from '../host/session-fields.js'
import { eventMessageSummary } from '../host/session-messages.js'
import { resolveSessionState, sessionStatus } from '../host/session-state.js'
import {
  listSessionItems,
  readSessionSnapshot,
  type SessionSnapshot,
} from '../host/session-store.js'
import {
  archivedSessionIds,
  loadWorkspaces,
  matchesWorkspace,
  workspaceForSession,
} from '../host/workspace-lookup.js'
import { readServices, requireController } from '../host/services.js'
import type { SessionSummary, WorkspaceSummary } from '../host/contracts.js'
import { integerOption } from '../shared/args.js'
import {
  ErrorCode,
  OwnerFilter,
  SessionEventKind,
  SessionStatus,
  StatusFilter,
  ToolName,
} from '../shared/enums.js'
import { errorMessage, controlHubError, controlHubText } from '../shared/errors.js'
import { callerCwdOf, callerIdOf } from '../shared/exec.js'
import {
  DEFAULT_LIST_OFFSET,
  MAX_LIST_LIMIT,
  MAX_RECENT_MESSAGES,
  MIN_LIST_LIMIT,
  MIN_LIST_OFFSET,
  MIN_RECENT_MESSAGES,
} from '../shared/limits.js'
import { cwdKey } from '../shared/paths.js'
import type {
  HostContext,
  SessionDetail,
  SessionEventView,
  SessionMessageView,
  SessionView,
  ToolExecContext,
  WorkspaceFilter,
} from '../shared/types.js'
import { isSessionVisible, type VisibilityRules } from '../domain/visibility.js'
import {
  coerceArguments,
  optionsHint,
  textOutput,
  withTolerantArguments,
} from './tool-definition.js'

const SESSION_LIST_DESCRIPTION = [
  'List DeepSeek Harness sessions with their workspace, cwd, status, model and owner.',
  'Use it to find a session id before calling session_get.',
].join(' ')

const SESSION_GET_DESCRIPTION = [
  'Show one DeepSeek Harness session: metadata, owner, status, and optionally the most recent user/assistant messages.',
].join(' ')

/**
 * Every accepted `status` value, in the order the schema advertises them.
 *
 * Built from the enum so the schema, its description and the executor cannot
 * drift from the executor's own vocabulary; the host validates against this
 * list before the tool ever runs.
 */
const STATUS_FILTER_VALUES = Object.values(StatusFilter)

/** The `status` description, whose accepted values are derived from the enum. */
const STATUS_FILTER_DESCRIPTION = [
  'Status filter.',
  optionsHint(STATUS_FILTER_VALUES),
  '"all" disables status filtering.',
].join(' ')

/** Build the read-only session tools bound to a host context and config. */
export function createReadTools(ctx: HostContext, readSettings: SettingsReader): ToolDefinition[] {
  return [createSessionListTool(ctx, readSettings), createSessionGetTool(ctx, readSettings)]
}

/**
 * The parameter contract of `session_list`.
 *
 * Only the defaults depend on the resolved config; the names, types and
 * descriptions are fixed, and the host derives the JSON Schema from this map.
 */
function sessionListParameters(policy: ResolvedToolPolicy) {
  return {
    workspace: {
      type: 'string',
      description: 'Workspace id, title, or path. Paths are resolved and compared case-insensitively.',
    },
    cwd: {
      type: 'string',
      description: 'Exact session cwd (resolved before comparison).',
    },
    title_contains: {
      type: 'string',
      description: 'Case-insensitive substring of the session title.',
    },
    owner: {
      type: 'string',
      description: 'Owner filter: "self" (sessions you created, including subagent children), "any" (default), or another session id.',
      default: OwnerFilter.Any,
    },
    status: {
      type: 'string',
      description: STATUS_FILTER_DESCRIPTION,
      enum: STATUS_FILTER_VALUES,
      default: policy.status,
    },
    limit: {
      type: 'integer',
      description: `Maximum number of rows to return (default ${policy.limit}, max ${MAX_LIST_LIMIT}).`,
      default: policy.limit,
    },
    offset: {
      type: 'integer',
      description: 'Number of rows to skip after filtering (default 0).',
      default: DEFAULT_LIST_OFFSET,
    },
  } as const satisfies ParameterSchemaSpec
}

/** The arguments `session_list` accepts, as its declared schema types them. */
type SessionListArguments = InferArgs<ReturnType<typeof sessionListParameters>>

function createSessionListTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionList]
  const parameters = sessionListParameters(policy)
  const definition = defineTool({
    name: ToolName.SessionList,
    description: SESSION_LIST_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = readSettings()
      return executeSessionList(ctx, settings, settings.tools[ToolName.SessionList], args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

/** The parameter contract of `session_get`; only the default depends on the config. */
function sessionGetParameters(policy: ResolvedToolPolicy) {
  return {
    session_id: {
      type: 'string',
      description: 'Session id to read.',
      required: true,
    },
    include_recent: {
      type: 'integer',
      description: `Number of most recent user/assistant messages to include (default ${policy.recent}, max ${MAX_RECENT_MESSAGES}).`,
      default: policy.recent,
    },
  } as const satisfies ParameterSchemaSpec
}

/** The arguments `session_get` accepts, as its declared schema types them. */
type SessionGetArguments = InferArgs<ReturnType<typeof sessionGetParameters>>

function createSessionGetTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionGet]
  const parameters = sessionGetParameters(policy)
  const definition = defineTool({
    name: ToolName.SessionGet,
    description: SESSION_GET_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = readSettings()
      return executeSessionGet(ctx, settings, settings.tools[ToolName.SessionGet], args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

async function executeSessionList(
  ctx: HostContext,
  settings: ResolvedSettings,
  policy: ResolvedToolPolicy,
  args: SessionListArguments,
  exec: ToolExecContext,
): Promise<string> {
  const services = readServices(ctx)
  const controller = requireController(ctx)

  const workspaces = loadWorkspaces(services.workspaces)
  const archived = new Set(archivedSessionIds(services.workspaces))
  const owners = await readOwnerIndex()

  const workspaceFilter = buildWorkspaceFilter(args.workspace ?? '', workspaces)
  const cwdArg = args.cwd ?? ''
  const cwdFilter = cwdArg === '' ? null : cwdKey(cwdArg)
  const titleFilter = (args.title_contains ?? '').toLowerCase()
  const ownerFilter = buildOwnerFilter(args.owner ?? '')
  const statusFilter = args.status ?? policy.status
  const limit = integerOption(args.limit, policy.limit, MIN_LIST_LIMIT, MAX_LIST_LIMIT)
  const offset = integerOption(
    args.offset,
    DEFAULT_LIST_OFFSET,
    MIN_LIST_OFFSET,
    Number.MAX_SAFE_INTEGER,
  )

  const callerId = callerIdOf(exec)
  const rules: VisibilityRules = {
    scope: policy.scope,
    callerId,
    callerCwdKey: cwdKey(callerCwdOf(exec)),
    filters: settings.filters,
  }
  const items = await listSessionItems(controller)

  const views: SessionView[] = []
  for (const item of items) {
    const id = sessionIdOf(item)
    if (id === '') continue

    const cwd = sessionCwd(item)
    const title = sessionTitle(item)
    const status = sessionStatus(item, archived)
    const ownerId = owners[id]?.ownerSessionId
    // Filtering also has to see subagent children, which are never written to
    // the owner index; the column below still renders the recorded owner only.
    const creatorId = creatorOf(ownerId, item)
    const resolution = workspaceForSession(item, workspaces)
    const workspace = resolution.workspace ?? undefined

    if (!isSessionVisible({ sessionId: id, ownerId: ownerId ?? '', cwd, workspace }, rules)) {
      continue
    }
    if (!passesWorkspaceFilter(item, workspaceFilter, workspaces)) continue
    if (cwdFilter !== null && cwdKey(cwd) !== cwdFilter) continue
    if (titleFilter !== '' && !title.toLowerCase().includes(titleFilter)) continue
    if (!passesOwnerFilter(creatorId, ownerFilter, callerId)) continue
    const wantedStatus = statusForFilter(statusFilter)
    if (wantedStatus !== undefined && status !== wantedStatus) continue

    views.push({
      id,
      title,
      workspace: renderWorkspaceCell(resolution),
      cwd,
      status,
      model: sessionModel(item),
      permission: currentPresetOf(item),
      owner: ownerLabel(ownerId, callerId),
      updatedAt: sessionUpdatedAt(item),
    })
  }

  // Filter first, then page: `offset` is relative to the matching set, not to
  // the host listing, so a filtered page is never short by accident.
  return renderSessionList({
    rows: views.slice(offset, offset + limit),
    total: views.length,
    offset,
  })
}

async function executeSessionGet(
  ctx: HostContext,
  settings: ResolvedSettings,
  policy: ResolvedToolPolicy,
  args: SessionGetArguments,
  exec: ToolExecContext,
): Promise<string> {
  const sessionId = args.session_id ?? ''
  if (sessionId === '') return controlHubText('session_id is required')

  const services = readServices(ctx)

  // Read the session before anything else: a read failure has to keep the
  // host's own message instead of being flattened into "not found".
  let snapshot: SessionSnapshot
  try {
    snapshot = await readSessionSnapshot(ctx, sessionId, exec.signal)
  } catch (error) {
    return controlHubError(ErrorCode.GetFailed, errorMessage(error))
  }

  const header = snapshot.header
  const id = sessionIdOf(header) || sessionId
  const ownerId = (await readOwnerIndex())[id]?.ownerSessionId
  const callerId = callerIdOf(exec)
  const workspaces = loadWorkspaces(services.workspaces)
  const workspace =
    workspaceForSession({ sessionId: id, cwd: header.cwd }, workspaces).workspace ?? undefined
  const rules: VisibilityRules = {
    scope: policy.scope,
    callerId,
    callerCwdKey: cwdKey(callerCwdOf(exec)),
    filters: settings.filters,
  }
  const cwd = typeof header.cwd === 'string' ? header.cwd : ''

  if (!isSessionVisible({ sessionId: id, ownerId: ownerId ?? '', cwd, workspace }, rules)) {
    return controlHubError(ErrorCode.ScopeDenied, `session "${id}" is outside the configured read scope`)
  }

  // The status and the recorded model both come from the listing row, so they
  // are resolved in one read: `- status:` must agree with `session_list`, and
  // `- model:` has nowhere else to come from.
  const state = await resolveSessionState(services, services.controller, id)

  const recentCount = integerOption(
    args.include_recent,
    policy.recent,
    MIN_RECENT_MESSAGES,
    MAX_RECENT_MESSAGES,
  )
  const recentMessages = recentMessagesOf(snapshot.events, recentCount)

  const detail: SessionDetail = {
    id,
    createdAt: header.createdAt ?? header.created_at,
    cwd: header.cwd,
    parentSession: header.parentSession ?? header.parentSessionId,
    origin: header.origin,
    agentPreset: header.agentPreset ?? header.agentPresetId,
    status: state.status,
    model: state.model,
    permission: state.permission,
    owner: ownerLabel(ownerId, callerId),
    recentMessages,
  }
  return renderSessionDetail(detail)
}

/** The last `count` user/assistant messages of a session, oldest first. */
function recentMessagesOf(events: readonly unknown[], count: number): SessionMessageView[] {
  if (count <= 0) return []
  const messages = events.filter(isMessageEvent).slice(-count)
  return messages.map((event) => {
    const summary = eventMessageSummary(event)
    return {
      type: event.type,
      kind: sourceKindOf(event),
      text: summary.text,
      toolCalls: summary.toolCalls,
      hasReasoning: summary.hasReasoning,
    }
  })
}

/** A session event whose `type` names one of the conversation message kinds. */
interface MessageEvent extends SessionEventView {
  readonly type: SessionEventKind
}

function isMessageEvent(event: unknown): event is MessageEvent {
  if (typeof event !== 'object' || event === null) return false
  const type = (event as { readonly type?: unknown }).type
  return type === SessionEventKind.UserMessage || type === SessionEventKind.AssistantMessage
}

function sourceKindOf(event: SessionEventView): string {
  const kind = event.data?.source?.kind
  return typeof kind === 'string' ? kind : ''
}

/** The workspaces the `workspace` argument matched, or `null` when it was absent. */
function buildWorkspaceFilter(
  needle: string,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceFilter | null {
  if (needle === '') return null
  return {
    matched: workspaces.filter((workspace) => matchesWorkspace(workspace, needle)),
  }
}

/**
 * Whether a row belongs to the requested workspace.
 *
 * Ownership is inferred (see `workspaceForSession`): the host exposes no
 * explicit workspace attribution on a session, so a needle that names no
 * registered workspace cannot match anything — there is no id to compare
 * against. A workspace filter is only meaningful within the current registry.
 */
function passesWorkspaceFilter(
  item: SessionSummary,
  filter: WorkspaceFilter | null,
  workspaces: readonly WorkspaceSummary[],
): boolean {
  if (filter === null) return true
  if (filter.matched.length === 0) return false
  const workspace = workspaceForSession(item, workspaces).workspace
  return workspace !== null && filter.matched.includes(workspace)
}

function buildOwnerFilter(value: string): string {
  if (value === '' || value === OwnerFilter.Any) return OwnerFilter.Any
  return value
}

/**
 * The session that created this one: recorded owner, else its parent session.
 *
 * `session_create` records ownership in the plugin's own index, while a
 * subagent child is created by the host and only carries `parentSession` in its
 * header/listing row. Both count as "created by", so `owner: self` sees the
 * subagents the caller spawned without inventing an owner-index entry for them.
 */
function creatorOf(ownerId: unknown, item: SessionSummary): string {
  if (typeof ownerId === 'string' && ownerId !== '') return ownerId
  // The listing projection names it `parentSessionId`; a session header uses
  // `parentSession`. Either spelling is the same fact.
  const parent = item.parentSessionId ?? item.parentSession
  return typeof parent === 'string' ? parent : ''
}

function passesOwnerFilter(creatorId: string, filter: string, callerId: string): boolean {
  if (filter === OwnerFilter.Any) return true
  // `''` means "no creator known" and must never satisfy a filter: an
  // unidentified caller would otherwise match every unowned session.
  if (creatorId === '') return false
  if (filter === OwnerFilter.Self) return callerId !== '' && creatorId === callerId
  return creatorId === filter
}

function statusForFilter(filter: StatusFilter): SessionStatus | undefined {
  switch (filter) {
    case StatusFilter.Running:
      return SessionStatus.Running
    case StatusFilter.Idle:
      return SessionStatus.Idle
    case StatusFilter.Blank:
      return SessionStatus.Blank
    case StatusFilter.Archived:
      return SessionStatus.Archived
    case StatusFilter.All:
      return undefined
  }
}

function ownerLabel(ownerId: unknown, callerId: string | undefined): string {
  if (typeof ownerId !== 'string' || ownerId === '') return EMPTY_CELL
  return ownerId === callerId ? 'self' : ownerId
}
