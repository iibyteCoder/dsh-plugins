/**
 * The nine workspace tools: list, create, rename, move, delete, reorder a
 * session, pin, unpin, and archive every session of one workspace.
 *
 * This module owns everything a workspace call decides: parameter checks, the
 * strict target selector, the `filters` visibility gate, the `confirm` gate and
 * the host calls. It prints nothing itself — every user-visible string comes
 * from `format/workspace-renders.ts`, so a wording change never has to touch a
 * tool body and no tool has to spell the `control-hub:` prefix.
 *
 * Two host shapes meet here and must not be confused: the registry lists
 * entities carrying `id`, while every controller mutation takes `workspaceId`
 * and returns a `WorkspaceView` whose identity field is `workspaceId`. The
 * `WorkspaceSelection` type is the one place that narrowing happens.
 */
import { basename } from 'node:path'

import {
  defineTool,
  type InferArgs,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ConfirmPolicy, ResolvedFilters, ResolvedSettings, ResolvedToolPolicy, SettingsReader } from '../config/resolve.js'
import {
  callerWorkspaceOf,
  isWorkspaceVisible,
  resolveWorkspaceSelector,
} from '../domain/workspace-selector.js'
import { workspaceName } from '../format/renders.js'
import {
  renderArchiveSessionsFailure,
  renderConfirmRequired,
  renderMoveBeforeSelf,
  renderRequiredArgument,
  renderSessionBeforeSelf,
  renderSessionNotInWorkspace,
  renderAnchorSessionNotInWorkspace,
  renderSessionToolFailure,
  renderWorkspaceArchived,
  renderWorkspaceCreated,
  renderWorkspaceDeleted,
  renderWorkspaceHidden,
  renderWorkspaceList,
  renderWorkspaceMoved,
  renderWorkspacePin,
  renderWorkspaceRenamed,
  renderWorkspaceSelectorMiss,
  renderWorkspaceSessionMoved,
  renderWorkspaceToolFailure,
  type ConfirmGatedWorkspaceTool,
  type WorkspaceActiveSession,
  type WorkspaceArchivedView,
  type WorkspaceCreatedView,
  type WorkspaceDeletedView,
  type WorkspaceFailure,
  type WorkspaceListRow,
  type WorkspaceListView,
  type WorkspaceMovedView,
  type WorkspaceOrderEntry,
  type WorkspacePinView,
  type WorkspaceRenamedView,
  type WorkspaceSessionMovedView,
  type WorkspaceSessionOrderEntry,
} from '../format/workspace-renders.js'
import type {
  WorkspaceController,
  WorkspaceRegistry,
  WorkspaceSummary,
  WorkspaceView,
} from '../host/contracts.js'
import { requireWorkspaceController, requireWorkspaceRegistry } from '../host/services.js'
import { archivedSessionIds, loadWorkspaces } from '../host/workspace-lookup.js'
import { ConfirmPolicy as ConfirmPolicyValue, ToolName } from '../shared/enums.js'
import { callerCwdOf } from '../shared/exec.js'
import { MAX_HOST_ERROR_CAUSE_DEPTH } from '../shared/limits.js'
import type { HostContext, ToolExecContext } from '../shared/types.js'
import {
  coerceArguments,
  textOutput,
  withTolerantArguments,
  type BooleanParameter,
  type RequiredStringParameter,
  type StringParameter,
} from './tool-definition.js'

const WORKSPACE_LIST_DESCRIPTION = [
  'List the workspaces in sidebar order with their id, title, path and session counts',
  '(including how many of those sessions are archived or pinned).',
  'The workspace the calling session currently sits in is marked.',
].join(' ')

const WORKSPACE_CREATE_DESCRIPTION = [
  'Register an existing directory as a workspace.',
  'Only an existing directory can be registered: nothing is created on disk.',
  'Registering a path that is already registered returns the existing workspace instead of failing.',
  'An optional title is applied after registration; if renaming fails the registration still succeeds and the result says so.',
].join(' ')

const WORKSPACE_RENAME_DESCRIPTION = [
  'Change one workspace title.',
  'The title must be non-empty and must not duplicate another workspace title; the host validates both.',
].join(' ')

const WORKSPACE_MOVE_DESCRIPTION = [
  'Move one workspace within the sidebar order.',
  '`before` names the workspace to move it ahead of; omit it to move it to the end.',
  'The result reports the complete new order.',
].join(' ')

const WORKSPACE_DELETE_DESCRIPTION = [
  'Delete one workspace registration only: the directory, the session logs and their archived/pinned flags are kept,',
  'and the sessions the workspace accounted for become ungrouped.',
  'Deleting the default workspace is allowed but it will not be recreated automatically.',
].join(' ')

const WORKSPACE_MOVE_SESSION_DESCRIPTION = [
  'Move one session within its workspace session order.',
  'Only a session already belonging to that workspace can be moved;',
  '`before` names a session of the same workspace, and omitting it moves the session to the end.',
].join(' ')

const WORKSPACE_PIN_SESSION_DESCRIPTION = [
  'Pin one session ahead of the unpinned ones.',
  'The session must exist and must not be archived.',
].join(' ')

const WORKSPACE_UNPIN_SESSION_DESCRIPTION = [
  'Remove one session pin. Idempotent: a session that is not pinned stays unpinned.',
].join(' ')

const WORKSPACE_ARCHIVE_SESSIONS_DESCRIPTION = [
  'Archive every unarchived session of one workspace, keeping the workspace itself.',
  'When any member still has running work the whole call is refused without writing anything:',
  'no session is stopped or archived in that case.',
].join(' ')

/** The parameter map of `workspace_list`: it takes nothing. */
type WorkspaceListParameterMap = Record<string, never>

/** The parameter map of `workspace_create`. */
type WorkspaceCreateParameterMap = {
  readonly path: RequiredStringParameter
  readonly title: StringParameter
}

/** The parameter map of `workspace_rename`. */
type WorkspaceRenameParameterMap = {
  readonly workspace: RequiredStringParameter
  readonly title: RequiredStringParameter
}

/** The parameter map of `workspace_move`. */
type WorkspaceMoveParameterMap = {
  readonly workspace: RequiredStringParameter
  readonly before: StringParameter
}

/** The parameter map of `workspace_delete`. */
type WorkspaceDeleteParameterMap = {
  readonly workspace: RequiredStringParameter
  readonly confirm?: BooleanParameter
}

/** The parameter map of `workspace_move_session`. */
type WorkspaceMoveSessionParameterMap = {
  readonly workspace: RequiredStringParameter
  readonly session_id: RequiredStringParameter
  readonly before: StringParameter
}

/** The parameter map of `workspace_pin_session` and `workspace_unpin_session`. */
type WorkspaceSessionTargetParameterMap = {
  readonly session_id: RequiredStringParameter
}

/** The parameter map of `workspace_archive_sessions`. */
type WorkspaceArchiveSessionsParameterMap = {
  readonly workspace: RequiredStringParameter
  readonly confirm?: BooleanParameter
}

/** The arguments `workspace_create` accepts. */
type WorkspaceCreateArguments = InferArgs<WorkspaceCreateParameterMap>

/** The arguments `workspace_rename` accepts. */
type WorkspaceRenameArguments = InferArgs<WorkspaceRenameParameterMap>

/** The arguments `workspace_move` accepts. */
type WorkspaceMoveArguments = InferArgs<WorkspaceMoveParameterMap>

/** The arguments `workspace_delete` accepts. */
type WorkspaceDeleteArguments = InferArgs<WorkspaceDeleteParameterMap>

/** The arguments `workspace_archive_sessions` accepts. */
type WorkspaceArchiveSessionsArguments = InferArgs<WorkspaceArchiveSessionsParameterMap>

/** The arguments `workspace_move_session` accepts. */
type WorkspaceMoveSessionArguments = InferArgs<WorkspaceMoveSessionParameterMap>

/** The arguments `workspace_pin_session` and `workspace_unpin_session` accept. */
type WorkspaceSessionTargetArguments = InferArgs<WorkspaceSessionTargetParameterMap>

/**
 * The workspace facts one execution works on.
 *
 * Resolved once per call: the sidebar order, the filters to apply, and the
 * workspace the caller currently sits in (needed by the `non-owned` confirm
 * policy and by the `[当前]` marker). The registry is kept because the list tool
 * also reads the archived and pinned sets from it.
 */
interface WorkspaceLookup {
  readonly registry: WorkspaceRegistry
  readonly workspaces: readonly WorkspaceSummary[]
  readonly filters: ResolvedFilters
  readonly callerWorkspace: WorkspaceSummary | undefined
}

/** A workspace that resolved to exactly one target, with the id a mutation needs. */
interface WorkspaceSelection {
  readonly workspace: WorkspaceSummary
  readonly workspaceId: string
}

/** A refused target, already rendered as outward text. */
interface SelectionFailure {
  readonly error: string
}

/** What resolving one `workspace` argument produced. */
type SelectionOutcome = WorkspaceSelection | SelectionFailure

/** Everything the confirm gate needs to decide whether `confirm: true` is demanded. */
interface ConfirmGateRequest {
  readonly policy: ResolvedToolPolicy
  readonly tool: ConfirmGatedWorkspaceTool
  /** The selected target; its id is compared with the caller's workspace id. */
  readonly target: WorkspaceSelection
  /** The workspace the calling session sits in; `undefined` when unknown. */
  readonly callerWorkspace: WorkspaceSummary | undefined
  /** The decoded `confirm` argument; anything but `true` is "not given". */
  readonly confirmGiven: boolean | undefined
}

/** Build the nine workspace tools bound to one host context and settings reader. */
export function createWorkspaceTools(
  ctx: HostContext,
  readSettings: SettingsReader,
): ToolDefinition[] {
  return [
    createWorkspaceListTool(ctx, readSettings),
    createWorkspaceCreateTool(ctx, readSettings),
    createWorkspaceRenameTool(ctx, readSettings),
    createWorkspaceMoveTool(ctx, readSettings),
    createWorkspaceDeleteTool(ctx, readSettings),
    createWorkspaceMoveSessionTool(ctx, readSettings),
    createWorkspacePinSessionTool(ctx),
    createWorkspaceUnpinSessionTool(ctx),
    createWorkspaceArchiveSessionsTool(ctx, readSettings),
  ]
}

// --- tool definitions -------------------------------------------------------

function createWorkspaceListTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const parameters = {} as WorkspaceListParameterMap
  const definition = defineTool({
    name: ToolName.WorkspaceList,
    description: WORKSPACE_LIST_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      return executeWorkspaceList(ctx, readSettings(), exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspaceCreateTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const parameters: WorkspaceCreateParameterMap = {
    path: {
      type: 'string',
      description:
        'Directory to register as a workspace. It must already exist; the host canonicalizes the path.',
      required: true,
    },
    title: {
      type: 'string',
      description: 'Optional workspace title, applied after registration.',
    },
  }
  const definition = defineTool({
    name: ToolName.WorkspaceCreate,
    description: WORKSPACE_CREATE_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args) {
      return executeWorkspaceCreate(ctx, readSettings(), args)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspaceRenameTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const parameters: WorkspaceRenameParameterMap = {
    workspace: workspaceTargetParameter(),
    title: {
      type: 'string',
      description: 'New workspace title; must be non-empty and unique among workspaces.',
      required: true,
    },
  }
  const definition = defineTool({
    name: ToolName.WorkspaceRename,
    description: WORKSPACE_RENAME_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeWorkspaceRename(ctx, readSettings(), args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspaceMoveTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const parameters: WorkspaceMoveParameterMap = {
    workspace: workspaceTargetParameter(),
    before: workspaceBeforeParameter('Workspace to place the target before; omit to move it to the end.'),
  }
  const definition = defineTool({
    name: ToolName.WorkspaceMove,
    description: WORKSPACE_MOVE_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeWorkspaceMove(ctx, readSettings(), args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspaceDeleteTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.WorkspaceDelete]
  const parameters: WorkspaceDeleteParameterMap = {
    workspace: workspaceTargetParameter(),
    ...confirmParameter(policy.confirm, 'delete a workspace registration'),
  }
  const definition = defineTool({
    name: ToolName.WorkspaceDelete,
    description: withConfirmHint(WORKSPACE_DELETE_DESCRIPTION, policy.confirm),
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeWorkspaceDelete(ctx, readSettings(), args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspaceMoveSessionTool(
  ctx: HostContext,
  readSettings: SettingsReader,
): ToolDefinition {
  const parameters: WorkspaceMoveSessionParameterMap = {
    workspace: workspaceTargetParameter(),
    session_id: {
      type: 'string',
      description: 'Session id to reorder inside the workspace.',
      required: true,
    },
    before: {
      type: 'string',
      description:
        'Session of the same workspace to place the target before; omit to move it to the end.',
    },
  }
  const definition = defineTool({
    name: ToolName.WorkspaceMoveSession,
    description: WORKSPACE_MOVE_SESSION_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeWorkspaceMoveSession(ctx, readSettings(), args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createWorkspacePinSessionTool(ctx: HostContext): ToolDefinition {
  const definition = defineTool({
    name: ToolName.WorkspacePinSession,
    description: WORKSPACE_PIN_SESSION_DESCRIPTION,
    parameters: sessionTargetParameters(),
    output: textOutput(),
    host: 'independent',
    async execute(args) {
      return executeWorkspacePin(ctx, args, true)
    },
  })
  return withTolerantArguments(definition, (rawArgs) =>
    coerceArguments(sessionTargetParameters(), rawArgs),
  )
}

function createWorkspaceUnpinSessionTool(ctx: HostContext): ToolDefinition {
  const definition = defineTool({
    name: ToolName.WorkspaceUnpinSession,
    description: WORKSPACE_UNPIN_SESSION_DESCRIPTION,
    parameters: sessionTargetParameters(),
    output: textOutput(),
    host: 'independent',
    async execute(args) {
      return executeWorkspacePin(ctx, args, false)
    },
  })
  return withTolerantArguments(definition, (rawArgs) =>
    coerceArguments(sessionTargetParameters(), rawArgs),
  )
}

function createWorkspaceArchiveSessionsTool(
  ctx: HostContext,
  readSettings: SettingsReader,
): ToolDefinition {
  const policy = readSettings().tools[ToolName.WorkspaceArchiveSessions]
  const parameters: WorkspaceArchiveSessionsParameterMap = {
    workspace: workspaceTargetParameter(),
    ...confirmParameter(policy.confirm, 'archive every unarchived session of a workspace'),
  }
  const definition = defineTool({
    name: ToolName.WorkspaceArchiveSessions,
    description: withConfirmHint(WORKSPACE_ARCHIVE_SESSIONS_DESCRIPTION, policy.confirm),
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeWorkspaceArchiveSessions(ctx, readSettings(), args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

// --- parameter pieces -------------------------------------------------------

/** The shared `workspace` selector argument of every target-taking tool. */
function workspaceTargetParameter(): RequiredStringParameter {
  return {
    type: 'string',
    description:
      'Workspace id, exact canonical path, or title. A title is matched case-insensitively and must name exactly one workspace.',
    required: true,
  }
}

/** The optional `before` anchor of `workspace_move`. */
function workspaceBeforeParameter(description: string): StringParameter {
  return { type: 'string', description }
}

/** The shared `session_id` argument of the pin tools. */
function sessionTargetParameters(): WorkspaceSessionTargetParameterMap {
  return {
    session_id: { type: 'string', description: 'Session id.', required: true },
  }
}

/** The optional `confirm` member a confirm-gated tool declares. */
interface ConfirmParameterMember {
  readonly confirm?: BooleanParameter
}

/**
 * The `confirm` argument of a gated tool, or no argument at all.
 *
 * `confirm` is declared only when the resolved policy can actually demand it,
 * matching the session tools. The wording names a workspace rather than a
 * session, which is why this helper exists next to the shared `withConfirm`.
 */
function confirmParameter(confirm: ConfirmPolicy, verb: string): ConfirmParameterMember {
  if (confirm === ConfirmPolicyValue.Never) return {}
  const description =
    confirm === ConfirmPolicyValue.Always
      ? `Must be true to ${verb}.`
      : `Must be true to ${verb} when the target is not the caller's current workspace.`
  return { confirm: { type: 'boolean', description } }
}

/** Append the policy's confirmation hint to a tool description. */
function withConfirmHint(base: string, confirm: ConfirmPolicy): string {
  switch (confirm) {
    case ConfirmPolicyValue.Never:
      return base
    case ConfirmPolicyValue.NonOwned:
      return `${base} Acting on a workspace other than the caller's current workspace requires confirm: true.`
    case ConfirmPolicyValue.Always:
      return `${base} Every call requires confirm: true.`
  }
}

// --- execution --------------------------------------------------------------

/** Execute `workspace_list`. */
function executeWorkspaceList(
  ctx: HostContext,
  settings: ResolvedSettings,
  exec: ToolExecContext,
): string {
  const lookup = workspaceLookupOf(ctx, settings, exec)
  const archived = new Set(archivedSessionIds(lookup.registry))
  const pinned = new Set(pinnedSessionIds(lookup.registry))
  const currentId = lookup.callerWorkspace === undefined ? '' : workspaceIdOf(lookup.callerWorkspace)

  const rows: WorkspaceListRow[] = []
  let hiddenCount = 0
  for (const workspace of lookup.workspaces) {
    if (!isWorkspaceVisible(workspace, lookup.filters)) {
      hiddenCount += 1
      continue
    }
    const id = workspaceIdOf(workspace)
    const isCurrent = currentId !== '' && id === currentId
    rows.push(listRow(workspace, rows.length + 1, isCurrent, archived, pinned))
  }

  const view: WorkspaceListView = { rows, hiddenCount }
  return renderWorkspaceList(view)
}

/** One `workspace_list` row, with the membership counts of the archived/pinned sets. */
function listRow(
  workspace: WorkspaceSummary,
  index: number,
  current: boolean,
  archived: ReadonlySet<string>,
  pinned: ReadonlySet<string>,
): WorkspaceListRow {
  const sessionIds = sessionIdsOf(workspace)
  return {
    index,
    current,
    title: titleOf(workspace),
    id: workspaceIdOf(workspace),
    path: pathOf(workspace),
    sessionCount: sessionIds.length,
    archivedCount: sessionIds.filter((sessionId) => archived.has(sessionId)).length,
    pinnedCount: sessionIds.filter((sessionId) => pinned.has(sessionId)).length,
  }
}

/** Execute `workspace_create`. */
async function executeWorkspaceCreate(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceCreateArguments,
): Promise<string> {
  const pathArg = args.path.trim()
  if (pathArg === '') return renderRequiredArgument('path')

  const requestedTitle = (args.title ?? '').trim()
  const filters = settings.filters
  const pseudo = pseudoWorkspaceOf(pathArg, requestedTitle)
  if (!isWorkspaceVisible(pseudo, filters)) return renderWorkspaceHidden(workspaceName(pseudo))

  const controller = requireWorkspaceController(ctx)
  let result
  try {
    result = await controller.create({ path: pathArg })
  } catch (error) {
    return renderWorkspaceToolFailure(
      ToolName.WorkspaceCreate,
      pathArg,
      describeHostError(error),
    )
  }

  const workspace = viewOf(result.workspace)
  if (!result.created) {
    const view: WorkspaceCreatedView = {
      workspaceId: workspace.workspaceId,
      title: workspace.title,
      defaultTitle: workspace.title,
      path: workspace.path,
      created: false,
      requestedTitle,
    }
    return renderWorkspaceCreated(view)
  }

  const renamed = await renameToRequestedTitle(controller, workspace, requestedTitle)
  const view: WorkspaceCreatedView = {
    workspaceId: renamed.workspace.workspaceId,
    title: renamed.workspace.title,
    defaultTitle: workspace.title,
    path: renamed.workspace.path,
    created: true,
    requestedTitle,
    ...(renamed.failure === undefined ? {} : { renameFailure: renamed.failure }),
  }
  return renderWorkspaceCreated(view)
}

/** The renamed view of a freshly registered workspace, or why the rename failed. */
interface RenameAttempt {
  readonly workspace: WorkspaceRecord
  readonly failure?: WorkspaceFailure
}

/**
 * Apply the requested title of a freshly registered workspace.
 *
 * The host always names a new workspace first, so a requested title is a second
 * call. Its failure must not undo the registration: the caller gets the
 * default-named workspace and a failure note instead.
 */
async function renameToRequestedTitle(
  controller: WorkspaceController,
  workspace: WorkspaceRecord,
  requestedTitle: string,
): Promise<RenameAttempt> {
  if (requestedTitle === '' || requestedTitle === workspace.title) return { workspace }
  try {
    const value = await controller.rename({
      workspaceId: workspace.workspaceId,
      title: requestedTitle,
    })
    return { workspace: viewOf(value.workspace) }
  } catch (error) {
    return { workspace, failure: describeHostError(error) }
  }
}

/** Execute `workspace_rename`. */
async function executeWorkspaceRename(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceRenameArguments,
  exec: ToolExecContext,
): Promise<string> {
  const title = args.title.trim()
  if (title === '') return renderRequiredArgument('title')

  const lookup = workspaceLookupOf(ctx, settings, exec)
  const selection = selectWorkspace(lookup, args.workspace, ToolName.WorkspaceRename)
  if ('error' in selection) return selection.error

  // The host mutates its record, so the old title has to be read before the call.
  const previousTitle = workspaceName(selection.workspace)
  const controller = requireWorkspaceController(ctx)
  try {
    const value = await controller.rename({ workspaceId: selection.workspaceId, title })
    const renamed = viewOf(value.workspace)
    const view: WorkspaceRenamedView = {
      workspaceId: renamed.workspaceId,
      title: renamed.title,
      previousTitle,
      path: renamed.path,
    }
    return renderWorkspaceRenamed(view)
  } catch (error) {
    return renderWorkspaceToolFailure(
      ToolName.WorkspaceRename,
      previousTitle,
      describeHostError(error),
    )
  }
}

/** Execute `workspace_move`. */
async function executeWorkspaceMove(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceMoveArguments,
  exec: ToolExecContext,
): Promise<string> {
  const lookup = workspaceLookupOf(ctx, settings, exec)
  const selection = selectWorkspace(lookup, args.workspace, ToolName.WorkspaceMove)
  if ('error' in selection) return selection.error

  const anchor = selectOptionalAnchor(lookup, args.before, ToolName.WorkspaceMove)
  if ('error' in anchor) return anchor.error
  if (anchor.before !== undefined && anchor.before.workspaceId === selection.workspaceId) {
    return renderMoveBeforeSelf(workspaceName(selection.workspace))
  }

  const controller = requireWorkspaceController(ctx)
  try {
    const order = await controller.insertBefore({
      workspaceId: selection.workspaceId,
      ...(anchor.before === undefined ? {} : { beforeWorkspaceId: anchor.before.workspaceId }),
    })
    const view: WorkspaceMovedView = {
      moved: workspaceName(selection.workspace),
      before: anchor.before === undefined ? '' : workspaceName(anchor.before.workspace),
      entries: orderEntries(order.workspaceIds, lookup.workspaces),
    }
    return renderWorkspaceMoved(view)
  } catch (error) {
    return renderWorkspaceToolFailure(
      ToolName.WorkspaceMove,
      workspaceName(selection.workspace),
      describeHostError(error),
    )
  }
}

/** The optional `before` anchor of an order change: absent, resolved, or refused. */
interface AnchorOutcome {
  /** The resolved anchor; `undefined` when the call named none. */
  readonly before?: WorkspaceSelection
  /** Rendered refusal; present instead of `before` when the anchor was refused. */
  readonly error?: string
}

/** Resolve the optional `before` argument, if the call gave one. */
function selectOptionalAnchor(
  lookup: WorkspaceLookup,
  needle: string | undefined,
  tool: ToolName,
): AnchorOutcome {
  const wanted = (needle ?? '').trim()
  if (wanted === '') return {}
  const selection = selectWorkspace(lookup, wanted, tool)
  return 'error' in selection ? { error: selection.error } : { before: selection }
}

/** Execute `workspace_delete`. */
async function executeWorkspaceDelete(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceDeleteArguments,
  exec: ToolExecContext,
): Promise<string> {
  const lookup = workspaceLookupOf(ctx, settings, exec)
  const selection = selectWorkspace(lookup, args.workspace, ToolName.WorkspaceDelete)
  if ('error' in selection) return selection.error

  const refusal = confirmRefusal({
    policy: settings.tools[ToolName.WorkspaceDelete],
    tool: ToolName.WorkspaceDelete,
    target: selection,
    callerWorkspace: lookup.callerWorkspace,
    confirmGiven: args.confirm,
  })
  if (refusal !== null) return refusal

  const sessionCount = sessionIdsOf(selection.workspace).length
  const controller = requireWorkspaceController(ctx)
  try {
    await controller.delete({ workspaceId: selection.workspaceId })
  } catch (error) {
    return renderWorkspaceToolFailure(
      ToolName.WorkspaceDelete,
      workspaceName(selection.workspace),
      describeHostError(error),
    )
  }

  const view: WorkspaceDeletedView = {
    workspaceId: selection.workspaceId,
    title: workspaceName(selection.workspace),
    sessionCount,
  }
  return renderWorkspaceDeleted(view)
}

/** Execute `workspace_move_session`. */
async function executeWorkspaceMoveSession(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceMoveSessionArguments,
  exec: ToolExecContext,
): Promise<string> {
  const sessionId = args.session_id.trim()
  if (sessionId === '') return renderRequiredArgument('session_id')

  const lookup = workspaceLookupOf(ctx, settings, exec)
  const selection = selectWorkspace(lookup, args.workspace, ToolName.WorkspaceMoveSession)
  if ('error' in selection) return selection.error

  const members = sessionIdsOf(selection.workspace)
  const workspaceTitle = workspaceName(selection.workspace)
  if (!members.includes(sessionId)) return renderSessionNotInWorkspace(sessionId, workspaceTitle)

  const before = (args.before ?? '').trim()
  if (before !== '') {
    if (!members.includes(before)) return renderAnchorSessionNotInWorkspace(before, workspaceTitle)
    if (before === sessionId) return renderSessionBeforeSelf(sessionId)
  }

  const controller = requireWorkspaceController(ctx)
  try {
    const value = await controller.insertSessionBefore({
      workspaceId: selection.workspaceId,
      sessionId,
      ...(before === '' ? {} : { beforeSessionId: before }),
    })
    const view: WorkspaceSessionMovedView = {
      workspaceTitle: workspaceName(value.workspace) === '' ? workspaceTitle : workspaceName(value.workspace),
      sessionId,
      before,
      entries: sessionOrderEntries(value.workspace.sessionIds),
    }
    return renderWorkspaceSessionMoved(view)
  } catch (error) {
    return renderWorkspaceToolFailure(
      ToolName.WorkspaceMoveSession,
      workspaceTitle,
      describeHostError(error),
    )
  }
}

/** Execute `workspace_pin_session` / `workspace_unpin_session`. */
async function executeWorkspacePin(
  ctx: HostContext,
  args: WorkspaceSessionTargetArguments,
  pinned: boolean,
): Promise<string> {
  const sessionId = args.session_id.trim()
  if (sessionId === '') return renderRequiredArgument('session_id')

  const controller = requireWorkspaceController(ctx)
  const tool = pinned ? ToolName.WorkspacePinSession : ToolName.WorkspaceUnpinSession
  try {
    const result = pinned
      ? await controller.pinSession({ sessionId })
      : await controller.unpinSession({ sessionId })
    const view: WorkspacePinView = {
      sessionId,
      pinned,
      pinnedSessionIds: result.pinnedSessionIds,
    }
    return renderWorkspacePin(view)
  } catch (error) {
    return renderSessionToolFailure(tool, sessionId, describeHostError(error))
  }
}

/** Execute `workspace_archive_sessions`. */
async function executeWorkspaceArchiveSessions(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: WorkspaceArchiveSessionsArguments,
  exec: ToolExecContext,
): Promise<string> {
  const lookup = workspaceLookupOf(ctx, settings, exec)
  const selection = selectWorkspace(lookup, args.workspace, ToolName.WorkspaceArchiveSessions)
  if ('error' in selection) return selection.error

  const refusal = confirmRefusal({
    policy: settings.tools[ToolName.WorkspaceArchiveSessions],
    tool: ToolName.WorkspaceArchiveSessions,
    target: selection,
    callerWorkspace: lookup.callerWorkspace,
    confirmGiven: args.confirm,
  })
  if (refusal !== null) return refusal

  const workspaceTitle = workspaceName(selection.workspace)
  const controller = requireWorkspaceController(ctx)
  try {
    const result = await controller.archiveAllSessions({ workspaceId: selection.workspaceId })
    const view: WorkspaceArchivedView = {
      workspaceTitle,
      newlyArchivedSessionIds: result.newlyArchivedSessionIds,
    }
    return renderWorkspaceArchived(view)
  } catch (error) {
    return renderArchiveSessionsFailure(workspaceTitle, describeHostError(error))
  }
}

// --- target resolution ------------------------------------------------------

/** Read the registry facts one execution needs. */
function workspaceLookupOf(
  ctx: HostContext,
  settings: ResolvedSettings,
  exec: ToolExecContext,
): WorkspaceLookup {
  const registry = requireWorkspaceRegistry(ctx)
  const workspaces = loadWorkspaces(registry)
  return {
    registry,
    workspaces,
    filters: settings.filters,
    callerWorkspace: callerWorkspaceOf(workspaces, callerCwdOf(exec)),
  }
}

/**
 * Resolve one `workspace` argument into a target a mutation can use.
 *
 * Three gates in a fixed order: the strict selector (id, then path, then a
 * unique title), the filters visibility rule, and the id narrowing the
 * controller requires. A refused target is rendered here, so a tool body never
 * formats a selector failure itself.
 */
function selectWorkspace(
  lookup: WorkspaceLookup,
  needle: string,
  tool: ToolName,
): SelectionOutcome {
  const wanted = needle.trim()
  const result = resolveWorkspaceSelector(lookup.workspaces, wanted)
  if (!result.ok) {
    return { error: renderWorkspaceSelectorMiss(wanted, result.reason, result.candidates) }
  }

  const workspaceId = workspaceIdOf(result.workspace)
  if (workspaceId === '') {
    const failure: WorkspaceFailure = {
      code: '',
      message: 'the workspace record carries no id',
      activeSessions: [],
    }
    return { error: renderWorkspaceToolFailure(tool, workspaceName(result.workspace), failure) }
  }

  if (!isWorkspaceVisible(result.workspace, lookup.filters)) {
    return { error: renderWorkspaceHidden(workspaceName(result.workspace)) }
  }
  return { workspace: result.workspace, workspaceId }
}

/**
 * The rendered refusal of a confirm-gated call, or `null` when it may proceed.
 *
 * `always` demands confirmation for every call; `non-owned` only when the target
 * is not the workspace the caller currently sits in (an unknown caller cwd
 * counts as not owned); `never` never demands it.
 */
function confirmRefusal(request: ConfirmGateRequest): string | null {
  if (!confirmDemanded(request)) return null
  if (request.confirmGiven === true) return null
  return renderConfirmRequired(request.tool, workspaceName(request.target.workspace))
}

/** Whether the resolved policy demands `confirm: true` for this target. */
function confirmDemanded(request: ConfirmGateRequest): boolean {
  switch (request.policy.confirm) {
    case ConfirmPolicyValue.Never:
      return false
    case ConfirmPolicyValue.Always:
      return true
    case ConfirmPolicyValue.NonOwned:
      return !isCallerWorkspace(request)
  }
}

/** Whether the target is the workspace the calling session sits in. */
function isCallerWorkspace(request: ConfirmGateRequest): boolean {
  const caller = request.callerWorkspace
  if (caller === undefined) return false
  const callerId = workspaceIdOf(caller)
  return callerId !== '' && callerId === request.target.workspaceId
}

// --- host failure normalization --------------------------------------------

/**
 * Normalize whatever a controller call threw into the facts a renderer needs.
 *
 * The host throws `RemoteError` values carrying `code`, `message` and `details`,
 * but a profile, a wrapper or a test double may throw a plain string or a
 * wrapper whose own message says nothing. The `cause` chain is therefore walked
 * a bounded number of times: the first code wins, and the message comes from
 * the entry that carries the code — so a wrapper's own "gateway call failed"
 * does not hide the host's diagnostic behind it.
 */
function describeHostError(error: unknown): WorkspaceFailure {
  const chain = errorChain(error)
  const code = firstCode(chain)
  return {
    code,
    message: firstMessage(chain, code),
    activeSessions: firstActiveSessions(chain),
  }
}

/** The thrown value followed by its `cause` chain, bounded. */
function errorChain(error: unknown): readonly unknown[] {
  const chain: unknown[] = []
  let current: unknown = error
  while (current !== undefined && current !== null && chain.length <= MAX_HOST_ERROR_CAUSE_DEPTH) {
    chain.push(current)
    current = typeof current === 'object' ? (current as { readonly cause?: unknown }).cause : undefined
  }
  return chain
}

/** The first non-empty host code in the chain. */
function firstCode(chain: readonly unknown[]): string {
  for (const entry of chain) {
    if (typeof entry !== 'object' || entry === null) continue
    const code = (entry as { readonly code?: unknown }).code
    if (typeof code === 'string' && code !== '') return code
  }
  return ''
}

/**
 * The message that belongs to the reported failure.
 *
 * When a chain entry carries the code, its message is the host's own words and
 * wins over an outer wrapper's; otherwise the first non-empty message is used.
 */
function firstMessage(chain: readonly unknown[], code: string): string {
  if (code !== '') {
    const hostEntry = chain.find(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        (entry as { readonly code?: unknown }).code === code,
    )
    const hostMessage = messageOf(hostEntry)
    if (hostMessage !== '') return hostMessage
  }
  for (const entry of chain) {
    const message = messageOf(entry)
    if (message !== '') return message
  }
  return ''
}

/** One chain entry's message, or `''` for any entry that has none. */
function messageOf(entry: unknown): string {
  if (typeof entry === 'string') return entry.trim()
  if (typeof entry !== 'object' || entry === null) return ''
  const message = (entry as { readonly message?: unknown }).message
  return typeof message === 'string' ? message.trim() : ''
}

/** The first active-session report in the chain. */
function firstActiveSessions(chain: readonly unknown[]): readonly WorkspaceActiveSession[] {
  for (const entry of chain) {
    if (typeof entry !== 'object' || entry === null) continue
    const sessions = activeSessionsOf((entry as { readonly details?: unknown }).details)
    if (sessions.length > 0) return sessions
  }
  return []
}

/** Parse `details.sessions` of a `workspace/sessions-active` failure. */
function activeSessionsOf(details: unknown): readonly WorkspaceActiveSession[] {
  if (typeof details !== 'object' || details === null) return []
  const sessions = (details as { readonly sessions?: unknown }).sessions
  if (!Array.isArray(sessions)) return []

  const parsed: WorkspaceActiveSession[] = []
  for (const entry of sessions) {
    if (typeof entry !== 'object' || entry === null) continue
    const sessionId = (entry as { readonly sessionId?: unknown }).sessionId
    if (typeof sessionId !== 'string' || sessionId === '') continue
    const activityKinds = activityKindsOf((entry as { readonly activity?: unknown }).activity)
    parsed.push({ sessionId, activityKinds })
  }
  return parsed
}

/** The `kind` values of one active session's activity list. */
function activityKindsOf(activity: unknown): readonly string[] {
  if (!Array.isArray(activity)) return []
  const kinds: string[] = []
  for (const entry of activity) {
    if (typeof entry !== 'object' || entry === null) continue
    const kind = (entry as { readonly kind?: unknown }).kind
    if (typeof kind === 'string' && kind !== '') kinds.push(kind)
  }
  return kinds
}

// --- workspace record narrowing --------------------------------------------

/** The registry id of a workspace, or `''` when the record carries none. */
function workspaceIdOf(workspace: WorkspaceSummary): string {
  return typeof workspace.id === 'string' ? workspace.id : ''
}

/** The title of a workspace, or `''` when the record carries none. */
function titleOf(workspace: WorkspaceSummary): string {
  return typeof workspace.title === 'string' ? workspace.title : ''
}

/** The path of a workspace, or `''` when the record carries none. */
function pathOf(workspace: WorkspaceSummary): string {
  return typeof workspace.path === 'string' ? workspace.path : ''
}

/** The session ids a workspace accounts for, ignoring malformed entries. */
function sessionIdsOf(workspace: WorkspaceSummary): readonly string[] {
  const ids = workspace.sessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/** The pinned session ids of the registry, ignoring malformed entries. */
function pinnedSessionIds(registry: WorkspaceRegistry): readonly string[] {
  const ids = registry.pinnedSessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/** The controller's own view of a workspace, narrowed to the strings it prints. */
interface WorkspaceRecord {
  readonly workspaceId: string
  readonly title: string
  readonly path: string
}

/** Narrow one `WorkspaceView` to the fields a result prints. */
function viewOf(view: WorkspaceView): WorkspaceRecord {
  return {
    workspaceId: typeof view.workspaceId === 'string' ? view.workspaceId : '',
    title: typeof view.title === 'string' ? view.title : '',
    path: typeof view.path === 'string' ? view.path : '',
  }
}

/**
 * The pseudo workspace `workspace_create` applies the filters to.
 *
 * A workspace that does not exist yet cannot be looked up, so its path and the
 * title it would get (the requested one, else the path's last segment) are what
 * the deny/allow lists are matched against.
 */
function pseudoWorkspaceOf(pathArg: string, requestedTitle: string): WorkspaceSummary {
  const title = requestedTitle === '' ? basename(pathArg) : requestedTitle
  return { path: pathArg, title }
}

/** Numbered sidebar-order entries for the ids the host returned. */
function orderEntries(
  workspaceIds: readonly string[],
  workspaces: readonly WorkspaceSummary[],
): readonly WorkspaceOrderEntry[] {
  return workspaceIds.map((workspaceId, index) => ({
    index: index + 1,
    workspaceId,
    title: titleOfWorkspaceId(workspaces, workspaceId),
  }))
}

/** The title the current registry reports for one id. */
function titleOfWorkspaceId(workspaces: readonly WorkspaceSummary[], workspaceId: string): string {
  const workspace = workspaces.find((candidate) => workspaceIdOf(candidate) === workspaceId)
  return workspace === undefined ? '' : titleOf(workspace)
}

/** Numbered in-workspace session-order entries. */
function sessionOrderEntries(sessionIds: readonly string[]): readonly WorkspaceSessionOrderEntry[] {
  return sessionIds.map((sessionId, index) => ({ index: index + 1, sessionId }))
}
