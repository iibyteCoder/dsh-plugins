/**
 * One read model of session state, shared by `session_list`, `session_get`,
 * `session_wait` and `session_search`.
 *
 * The host exposes several overlapping projections (listing rows, session
 * headers, live agents, archived ids). Keeping the precedence rules here
 * means the tools cannot disagree about whether a session is running,
 * archived or unknown.
 */
import path from 'node:path'

import { HostService, SessionEventKind, SessionStatus } from '../shared/enums.js'
import { errorMessage } from '../shared/errors.js'
import type { HostContext, SessionEventView } from '../shared/types.js'
import type {
  LiveSession,
  SessionController,
  SessionIdentity,
  SessionListValue,
  SessionObservation,
  SessionQueryService,
  SessionSummary,
  WorkspaceRegistry,
  WorkspaceSummary,
} from './contracts.js'
import { currentPresetOf } from './permission.js'
import type { HostServices } from './services.js'
import { readServices, serviceOf } from './services.js'

/** Absolute path, normalized, without trailing separators (case preserved). */
export function normalizeCwd(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return ''
  return stripTrailingSeparators(path.resolve(value.trim()))
}

/** Case-insensitive comparison key for a path. */
export function cwdKey(value: unknown): string {
  return normalizeCwd(value).toLowerCase()
}

/** True when `candidate` is `root` or lives below it; both are comparison keys. */
export function isWithinPath(candidate: string, root: string): boolean {
  if (candidate === root) return true
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  return candidate.startsWith(prefix)
}

function stripTrailingSeparators(resolved: string): string {
  const root = path.parse(resolved).root
  let value = resolved
  while (value.length > root.length && /[\\/]$/.test(value)) value = value.slice(0, -1)
  return value
}

/** Session id of a listing row or session header. */
export function sessionIdOf(item: SessionIdentity): string {
  const id = item.sessionId ?? item.id
  return typeof id === 'string' ? id : ''
}

export function sessionCwd(item: SessionSummary): string {
  const cwd = item.cwd ?? item.meta?.cwd
  return typeof cwd === 'string' ? cwd : ''
}

export function sessionTitle(item: SessionSummary): string {
  const title = item.projections?.values?.title ?? item.title
  return typeof title === 'string' ? title : ''
}

/** A recorded model choice, narrowed to the strings a renderer can print. */
interface RecordedModelSelection {
  /** Provider route; `''` when the host recorded none. */
  readonly provider: string
  /** Provider-owned model id; always non-empty. */
  readonly model: string
}

/**
 * The model choice recorded for a session, or `undefined` when it has none.
 *
 * The projection's wire view nests two choices under `modelSelection`:
 * `{ lastUsed, next }`, where the host has already folded a recorded-but-unused
 * selection into `next` and falls back to `lastUsed` when there is none. `next`
 * is therefore the choice the session will actually use and wins; `lastUsed`
 * stays as the fallback for a projection that only carries that half. A choice
 * whose model is not a non-empty string is "no model": inventing one would be
 * worse than the `-` placeholder.
 */
function recordedModelSelection(item: SessionSummary): RecordedModelSelection | undefined {
  const selection = item.projections?.values?.modelSelection
  const record = selection?.next ?? selection?.lastUsed
  if (record === undefined || record === null) return undefined

  const model = record.model
  if (typeof model !== 'string' || model === '') return undefined
  const provider = record.provider
  return { provider: typeof provider === 'string' ? provider : '', model }
}

/** The model id of a session, or `''` (the MODEL column then renders `-`). */
export function sessionModel(item: SessionSummary): string {
  return recordedModelSelection(item)?.model ?? ''
}

/**
 * The model of a session prefixed with its provider, e.g. `topspeed/moxing-…`.
 *
 * The provider is optional in the projection, so a session that only carries a
 * model id is rendered as that id rather than as a dangling `/model`.
 */
export function sessionModelDetail(item: SessionSummary): string {
  const record = recordedModelSelection(item)
  if (record === undefined) return ''
  return record.provider === '' ? record.model : `${record.provider}/${record.model}`
}

export function sessionUpdatedAt(item: SessionSummary): unknown {
  return item.updatedAt ?? item.projections?.values?.updatedAt ?? item.createdAt
}

/** The ids the workspace registry currently reports as archived. */
export function archivedSessionIds(registry: WorkspaceRegistry | undefined): string[] {
  const ids = registry?.archivedSessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/** The archived ids of the current profile. */
export function readArchivedIds(ctx: HostContext): string[] {
  return archivedSessionIds(readServices(ctx).workspaces)
}

export function isArchived(registry: WorkspaceRegistry | undefined, id: string): boolean {
  const ids = registry?.archivedSessionIds
  return Array.isArray(ids) && ids.includes(id)
}

/**
 * Load the workspace listing; failures degrade to "no workspaces".
 *
 * The host's `list()` is synchronous, so this is a plain read: a promise-shaped
 * value is a broken registry, not a pending one, and is rejected by the array
 * check along with every other unexpected shape.
 */
export function loadWorkspaces(
  registry: WorkspaceRegistry | undefined,
): readonly WorkspaceSummary[] {
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return []
  try {
    const listed = registry.list()
    return Array.isArray(listed) ? listed : []
  } catch {
    return []
  }
}

/** True when a workspace matches an id, case-insensitive title, or normalized path. */
export function matchesWorkspace(workspace: WorkspaceSummary, needle: string): boolean {
  if (typeof workspace.id === 'string' && workspace.id === needle) return true
  if (typeof workspace.title === 'string' && workspace.title.toLowerCase() === needle.toLowerCase()) {
    return true
  }
  const key = cwdKey(needle)
  return key !== '' && cwdKey(workspace.path) === key
}

/**
 * The name a result uses for a workspace: its title, else its path.
 *
 * A title is what a caller recognizes, but the registry record makes it
 * optional; the path is the durable field next to it, so it is the honest
 * fallback and keeps a result from printing an empty name.
 */
export function workspaceName(workspace: WorkspaceSummary): string {
  const title = workspace.title
  if (typeof title === 'string' && title.trim() !== '') return title
  const candidate = workspace.path
  return typeof candidate === 'string' ? candidate : ''
}

/**
 * Whether two summaries describe the same workspace.
 *
 * The registry id is the identity the host itself uses. A summary that carries
 * no id can only be matched by its path — the other durable field — so the
 * comparison degrades instead of reporting a false "different workspace".
 */
export function sameWorkspace(left: WorkspaceSummary, right: WorkspaceSummary): boolean {
  if (typeof left.id === 'string' && left.id !== '') {
    return typeof right.id === 'string' && left.id === right.id
  }
  const key = cwdKey(left.path)
  return key !== '' && key === cwdKey(right.path)
}

/** Resolve a workspace argument against the current registry. */
export function findWorkspace(ctx: HostContext, needle: string): WorkspaceSummary | null {
  const registry = serviceOf(ctx, HostService.WorkspaceRegistry) as WorkspaceRegistry | undefined
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return null

  let listed: readonly WorkspaceSummary[]
  try {
    listed = registry.list()
  } catch {
    return null
  }

  const workspaces = Array.isArray(listed) ? listed : []
  const match = workspaces.find((workspace) => matchesWorkspace(workspace, needle))
  if (match === undefined || typeof match.id !== 'string' || match.id === '') return null
  return match
}

/**
 * The workspace a session belongs to.
 *
 * The host exposes no explicit "this session belongs to that workspace" field —
 * neither the listing row nor the session header carries one — so ownership can
 * only be inferred, in descending priority:
 *
 * 1. the workspace whose `sessionIds` registers the session (deepest on ties);
 * 2. the deepest workspace whose `path` contains the session cwd.
 *
 * Registration wins because it is an explicit membership fact, while a path is
 * only a durable naming coincidence. The registry lists a parent workspace
 * before its nested ones and a parent's path also contains the child's
 * sessions, which is why the deepest candidate is taken. Only when neither rule
 * matches is the session ungrouped.
 */
export function workspaceForSession(
  item: SessionSummary,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceSummary | undefined {
  const id = sessionIdOf(item)
  if (id !== '') {
    const registered = deepest(
      workspaces.filter(
        (workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(id),
      ),
    )
    if (registered !== undefined) return registered
  }

  return deepestContaining(cwdKey(sessionCwd(item)), workspaces)
}

/**
 * The workspace that owns a cwd: exact path first, then the deepest containing
 * one.
 *
 * The host only attaches a created session to a workspace when the request
 * carries a `workspaceId`, so `session_create` resolves a cwd target through
 * this rule. Workspaces without a non-empty string id are skipped: the host
 * cannot attach a session to them.
 */
export function workspaceForCwd(
  cwd: string,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceSummary | undefined {
  const key = cwdKey(cwd)
  if (key === '') return undefined

  const identified = workspaces.filter(hasWorkspaceId)
  const exact = identified.find((workspace) => cwdKey(workspace.path) === key)
  if (exact !== undefined) return exact
  return deepestContaining(key, identified)
}

/** True when the workspace carries the id the host can attach a session to. */
function hasWorkspaceId(
  workspace: WorkspaceSummary,
): workspace is WorkspaceSummary & { readonly id: string } {
  return typeof workspace.id === 'string' && workspace.id.trim() !== ''
}

/**
 * The deepest workspace whose path contains `key` (a comparison key).
 *
 * A parent workspace is listed before its nested ones, so the longest path is
 * the most specific owner.
 */
function deepestContaining(
  key: string,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceSummary | undefined {
  if (key === '') return undefined
  return deepest(
    workspaces.filter((workspace) => {
      const root = cwdKey(workspace.path)
      return root !== '' && isWithinPath(key, root)
    }),
  )
}

/** The candidate with the longest path, falling back to registry order on ties. */
function deepest(candidates: readonly WorkspaceSummary[]): WorkspaceSummary | undefined {
  let best: WorkspaceSummary | undefined
  let bestLength = -1
  for (const candidate of candidates) {
    const length = cwdKey(candidate.path).length
    if (best === undefined || length > bestLength) {
      best = candidate
      bestLength = length
    }
  }
  return best
}

/** The host listing, normalized to an array. */
export async function listSessionItems(
  controller: SessionController,
): Promise<readonly SessionSummary[]> {
  // The host declares a cancellation signal as the second positional argument
  // of `list`. This read carries no signal of its own, so it passes the slot
  // explicitly: the current implementation tolerates `undefined`, but that
  // tolerance is an internal detail and is not guaranteed.
  const listing: SessionListValue | undefined = await controller.list({}, undefined)
  const items = listing?.items
  return Array.isArray(items) ? (items as readonly SessionSummary[]) : []
}

/** Find one row in the host listing; a missing controller or a failure yields `undefined`. */
export async function findSessionItem(
  controller: SessionController | undefined,
  id: string,
): Promise<SessionSummary | undefined> {
  if (controller === undefined || typeof controller.list !== 'function') return undefined
  try {
    const items = await listSessionItems(controller)
    return items.find((item) => sessionIdOf(item) === id)
  } catch {
    return undefined
  }
}

/**
 * Session id → title projection.
 *
 * Search hits carry no title, so `session_search` completes them from this one
 * read model instead of inventing a second listing. A missing controller or a
 * failing listing yields an empty map: a title is enrichment, not a reason to
 * fail the search.
 */
export async function readSessionTitles(
  ctx: HostContext,
): Promise<ReadonlyMap<string, string>> {
  const controller = serviceOf(ctx, HostService.SessionController) as
    | SessionController
    | null
    | undefined
  if (controller === undefined || controller === null) return new Map()

  let items: readonly SessionSummary[]
  try {
    items = await listSessionItems(controller)
  } catch {
    return new Map()
  }

  const titles = new Map<string, string>()
  for (const item of items) {
    const id = sessionIdOf(item)
    if (id === '') continue
    const title = sessionTitle(item)
    if (title !== '') titles.set(id, title)
  }
  return titles
}

/**
 * The one status rule: archived > running > blank > idle.
 *
 * `blank` means "created but never ran", which is a distinct state from `idle`
 * and must survive an agent being loaded for the session. Both read tools call
 * this function, so a session can never be `blank` in `session_list` and `idle`
 * in `session_get`.
 *
 * The listing row is authoritative whenever it exists. The live agent status is
 * a fallback for a session the listing does not know (a listing that failed, or
 * a controller the profile does not provide), and `unknown` is what remains.
 */
export function statusOf(
  item: SessionSummary | undefined,
  agentStatus: string,
  archived: boolean,
): SessionStatus {
  if (archived) return SessionStatus.Archived
  if (item?.running === true || agentStatus === SessionStatus.Running) return SessionStatus.Running
  if (item?.blank === true) return SessionStatus.Blank
  if (item !== undefined) return SessionStatus.Idle
  if (agentStatus !== '') return toSessionStatus(agentStatus)
  return SessionStatus.Unknown
}

/** Status of a listing row, with the archived projection taking precedence. */
export function sessionStatus(item: SessionSummary, archived: ReadonlySet<string>): SessionStatus {
  return statusOf(item, '', archived.has(sessionIdOf(item)))
}

function toSessionStatus(value: string): SessionStatus {
  switch (value) {
    case SessionStatus.Running:
      return SessionStatus.Running
    case SessionStatus.Idle:
      return SessionStatus.Idle
    case SessionStatus.Blank:
      return SessionStatus.Blank
    case SessionStatus.Archived:
      return SessionStatus.Archived
    default:
      return SessionStatus.Unknown
  }
}

function readAgentStatus(services: HostServices, id: string): string {
  try {
    const status: unknown = services.agents?.get?.(id)?.status
    return typeof status === 'string' ? status : ''
  } catch {
    return ''
  }
}

/**
 * The listing facts `session_get` renders about one session.
 *
 * All three come from the same listing row, so they are resolved together: one
 * read cannot disagree with itself, and the detail's `- status:` / `- model:` /
 * `- permission:` lines stay equal to what `session_list` prints for the same
 * session.
 */
export interface SessionReadState {
  readonly status: SessionStatus
  /** `provider/model` of the recorded choice; `''` when the session has none. */
  readonly model: string
  /** The permission preset; `''` when the host reports none. */
  readonly permission: string
}

/**
 * Resolve the status, model and permission of one session by id
 * (`session_get`).
 *
 * The status rule itself lives in `statusOf`; this function only performs the
 * reads that rule needs. Archiving is a profile-wide fact the listing cannot
 * see, while `blank` exists only on the listing row, so both are read — for an
 * archived session too, because the same row feeds the model and permission
 * lines.
 *
 * `findSessionItem` pulls the full listing on every call. That is a known cost
 * of this path, deliberately not optimized here.
 */
export async function resolveSessionState(
  services: HostServices,
  controller: SessionController | undefined,
  id: string,
): Promise<SessionReadState> {
  const item = await findSessionItem(controller, id)
  const agentStatus = readAgentStatus(services, id)
  return {
    status: statusOf(item, agentStatus, isArchived(services.workspaces, id)),
    model: item === undefined ? '' : sessionModelDetail(item),
    permission: item === undefined ? '' : currentPresetOf(item),
  }
}

/** One exact read of a session: its durable header and committed events. */
export interface SessionSnapshot {
  readonly header: Record<string, unknown>
  readonly events: readonly unknown[]
}

function isLiveSession(value: unknown): value is LiveSession {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { readonly snapshotEvents?: unknown }).snapshotEvents === 'function'
  )
}

/** Release one borrowed observation; the host pins a cold read until disposal. */
function releaseObservation(observation: SessionObservation): void {
  observation[Symbol.dispose]?.()
}

/**
 * Read one session's header and events through the host's own session reads.
 *
 * A live session is read from the session store, which is the cheapest exact
 * view and never touches persistence. A session that is not resident is read
 * through `sessionQuery.observeSession` with projections disabled: this tool
 * renders the log, not projection state, so computing it would be wasted work.
 *
 * Failures are thrown with the host's original message instead of being
 * flattened into "not found": the caller has to report what actually broke.
 */
export async function readSessionSnapshot(
  ctx: HostContext,
  sessionId: string,
  signal?: AbortSignal,
): Promise<SessionSnapshot> {
  const failures: string[] = []

  try {
    const live = readServices(ctx).sessions?.get?.(sessionId)
    if (live !== undefined && live !== null) {
      if (!isLiveSession(live)) {
        throw new Error(`live session "${sessionId}" exposes no event snapshot`)
      }
      // `snapshotEvents()` is @deprecated on the host: existing calls may stay
      // for now, but new ones are prohibited. This live fast path is the last
      // call site; migrating it to `sessionQuery` is tracked as follow-up work.
      const events: unknown = live.snapshotEvents()
      return { header: live.header, events: Array.isArray(events) ? events : [] }
    }
  } catch (error) {
    failures.push(errorMessage(error))
  }

  const query = serviceOf(ctx, HostService.SessionQuery) as SessionQueryService | undefined
  if (query !== undefined && query !== null && typeof query.observeSession === 'function') {
    try {
      const observation = await query.observeSession(sessionId, {
        projectionMode: 'none',
        ...(signal === undefined ? {} : { signal }),
      })
      if (observation === undefined || observation === null || typeof observation !== 'object') {
        throw new Error(`session "${sessionId}" read returned no snapshot`)
      }
      try {
        const events: unknown = observation.events
        return { header: observation.header, events: Array.isArray(events) ? events : [] }
      } finally {
        releaseObservation(observation)
      }
    } catch (error) {
      failures.push(errorMessage(error))
    }
  }

  const lastFailure = failures[failures.length - 1]
  if (lastFailure !== undefined) throw new Error(lastFailure)
  throw new Error(
    `session "${sessionId}" cannot be read: neither the session store nor the session query service is available`,
  )
}

/** Text of a message event's content blocks. */
export function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (block): block is { readonly type: 'text'; readonly text: string } =>
        typeof block === 'object' &&
        block !== null &&
        (block as { readonly type?: unknown }).type === 'text' &&
        typeof (block as { readonly text?: unknown }).text === 'string',
    )
    .map((block) => block.text)
    .join('\n')
}

/**
 * The content of one conversation event, unwrapped from its envelope.
 *
 * `user/message` carries its content directly, while `assistant/message` wraps
 * the assistant message under `message`; the log's assistant content is only
 * reachable through that wrapper. The direct form stays supported for events
 * recorded by older plugins. Text and non-text blocks therefore always come
 * from the same array.
 */
function eventMessageContent(event: SessionEventView): unknown {
  return event.data?.message?.content ?? event.data?.content
}

/** Text of one conversation event. */
export function eventMessageText(event: SessionEventView): string {
  return extractMessageText(eventMessageContent(event))
}

/** What one message event says, beyond its (possibly empty) text. */
export interface MessageSummary {
  readonly text: string
  /** Names of the `tool-call` blocks, in the order they appear. */
  readonly toolCalls: readonly string[]
  /** Whether the message carries a `reasoning` block. */
  readonly hasReasoning: boolean
}

/** Names of the message's `tool-call` blocks, skipping malformed or empty names. */
function toolCallNames(content: unknown): readonly string[] {
  if (!Array.isArray(content)) return []
  const names: string[] = []
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    if ((block as { readonly type?: unknown }).type !== 'tool-call') continue
    const name = (block as { readonly name?: unknown }).name
    if (typeof name === 'string' && name !== '') names.push(name)
  }
  return names
}

/** Whether any block of the message is a `reasoning` block. */
function hasReasoningBlock(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.some(
    (block) =>
      typeof block === 'object' &&
      block !== null &&
      (block as { readonly type?: unknown }).type === 'reasoning',
  )
}

/**
 * Summarize one message event: its text plus the block kinds a renderer needs
 * when the text is empty (a pure tool call, or reasoning only).
 */
export function eventMessageSummary(event: SessionEventView): MessageSummary {
  const content = eventMessageContent(event)
  return {
    text: extractMessageText(content),
    toolCalls: toolCallNames(content),
    hasReasoning: hasReasoningBlock(content),
  }
}

/** The last assistant message of a session, or `undefined` when there is none. */
export function lastAssistantEvent(events: readonly unknown[]): SessionEventView | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (
      typeof event === 'object' &&
      event !== null &&
      (event as { readonly type?: unknown }).type === SessionEventKind.AssistantMessage
    ) {
      return event as SessionEventView
    }
  }
  return undefined
}
