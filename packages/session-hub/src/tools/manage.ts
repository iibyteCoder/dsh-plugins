/**
 * Mutating session tools: `session_update`, `session_close`, `session_open`.
 *
 * Authorization is enforced here against the plugin's owner index, before any
 * host change is attempted. Each tool reads its own resolved policy for
 * `targets`, `confirm` and (where it applies) `allowSelf`. The tools never
 * throw: every failure is rendered as `session-hub: ...` text so a misbehaving
 * call cannot take down the agent.
 */
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings, ResolvedToolPolicy } from '../config/resolve.js'
import { authorizeTarget } from '../domain/authorization.js'
import { resolveModelSelection } from '../domain/model-selection.js'
import { permissionOutcome, unknownPresetMessage } from '../domain/permission.js'
import { planWorkspaceMove, WorkspaceMoveKind } from '../domain/workspace-move.js'
import {
  renderClosed,
  renderModelSelection,
  renderOpened,
  renderText,
  renderUpdated,
} from '../format/renders.js'
import type { SessionController } from '../host/contracts.js'
import { applyPermissionPreset, isKnownPreset, readPermissionCatalog } from '../host/permission.js'
import { findSessionItem, sessionCwd, workspaceName } from '../host/session-access.js'
import { requireController, requireWorkspaceController } from '../host/services.js'
import {
  attachTo,
  detachFrom,
  findMembership,
  findMemberships,
  memberWorkspacesOf,
  membershipOf,
} from '../host/workspace-membership.js'
import { asToolArgs, stringArg } from '../shared/args.js'
import { ErrorCode, PermissionSource, ToolName } from '../shared/enums.js'
import { errorMessage, sessionHubError, sessionHubText, toErrorText } from '../shared/errors.js'
import { callerIdOf } from '../shared/exec.js'
import type {
  HostContext,
  ModelChangeView,
  PermissionOutcome,
  TitleChangeView,
  ToolArgs,
  ToolExecContext,
  UpdatedSessionView,
  WorkspaceChangeView,
} from '../shared/types.js'

const SESSION_UPDATE_DESCRIPTION =
  'Update an existing DeepSeek Harness session: rename it, select its model, switch its permission preset and/or move it between workspace groups.'

const SESSION_CLOSE_DESCRIPTION = [
  'Close a DeepSeek Harness session by archiving it and stopping its activity.',
  'Restore it later with session_open.',
].join(' ')

const SESSION_OPEN_DESCRIPTION = [
  'Restore a previously closed (archived) DeepSeek Harness session. It is idempotent.',
].join(' ')

/** Build the mutating session tools bound to a host context and config. */
export function createManageTools(ctx: HostContext, settings: ResolvedSettings): ToolDefinition[] {
  return [
    createSessionUpdateTool(ctx, settings.tools[ToolName.SessionUpdate]),
    createSessionCloseTool(ctx, settings.tools[ToolName.SessionClose]),
    createSessionOpenTool(ctx, settings.tools[ToolName.SessionOpen]),
  ]
}

function createSessionUpdateTool(ctx: HostContext, policy: ResolvedToolPolicy): ToolDefinition {
  const properties: Record<string, unknown> = {
    session_id: {
      type: 'string',
      description: 'Session id to update.',
    },
    title: {
      type: 'string',
      description: 'New session title.',
    },
    model: {
      type: 'string',
      description: 'Model id to select. Resolved against the model catalog when provider is omitted.',
    },
    provider: {
      type: 'string',
      description: 'Provider id for model. Requires model.',
    },
    reasoning_effort: {
      type: 'string',
      description: 'Reasoning effort for the selected model. Requires model.',
    },
    permission_preset: {
      type: 'string',
      description: 'Permission preset to switch the session to (see the host /permission command).',
    },
    workspace: {
      type: 'string',
      description:
        'Workspace id, title, or path to move the session into; the workspace path must equal the session cwd. An empty string moves it out of every workspace group.',
    },
  }
  addConfirmProperty(properties, policy.confirm, 'update')

  return {
    name: ToolName.SessionUpdate,
    description: withConfirmHint(SESSION_UPDATE_DESCRIPTION, policy.confirm),
    parameters: {
      type: 'object',
      properties,
      required: ['session_id'],
    },
    output: {
      schema: { type: 'string' },
      render: renderText,
    },
    async execute(rawArgs, exec) {
      try {
        return await executeSessionUpdate(ctx, rawArgs, exec, policy)
      } catch (error) {
        return toErrorText(error)
      }
    },
  } satisfies ToolDefinition
}

function createSessionCloseTool(ctx: HostContext, policy: ResolvedToolPolicy): ToolDefinition {
  const properties: Record<string, unknown> = {
    session_id: {
      type: 'string',
      description: 'Session id to close.',
    },
  }
  addConfirmProperty(properties, policy.confirm, 'close')

  return {
    name: ToolName.SessionClose,
    description: withConfirmHint(SESSION_CLOSE_DESCRIPTION, policy.confirm),
    parameters: {
      type: 'object',
      properties,
      required: ['session_id'],
    },
    output: {
      schema: { type: 'string' },
      render: renderText,
    },
    async execute(rawArgs, exec) {
      try {
        return await executeSessionClose(ctx, rawArgs, exec, policy)
      } catch (error) {
        return toErrorText(error)
      }
    },
  } satisfies ToolDefinition
}

function createSessionOpenTool(ctx: HostContext, policy: ResolvedToolPolicy): ToolDefinition {
  const properties: Record<string, unknown> = {
    session_id: {
      type: 'string',
      description: 'Session id to restore from the archive.',
    },
  }
  addConfirmProperty(properties, policy.confirm, 'open')

  return {
    name: ToolName.SessionOpen,
    description: withConfirmHint(SESSION_OPEN_DESCRIPTION, policy.confirm),
    parameters: {
      type: 'object',
      properties,
      required: ['session_id'],
    },
    output: {
      schema: { type: 'string' },
      render: renderText,
    },
    async execute(rawArgs, exec) {
      try {
        return await executeSessionOpen(ctx, rawArgs, exec, policy)
      } catch (error) {
        return toErrorText(error)
      }
    },
  } satisfies ToolDefinition
}

/** `confirm` only exists in the schema when it can actually be required. */
function addConfirmProperty(
  properties: Record<string, unknown>,
  confirm: ResolvedToolPolicy['confirm'],
  verb: string,
): void {
  if (confirm === 'never') return
  properties.confirm = {
    type: 'boolean',
    description:
      confirm === 'always'
        ? `Must be true to ${verb} any session.`
        : `Must be true to ${verb} a session the caller did not create.`,
  }
}

function withConfirmHint(base: string, confirm: ResolvedToolPolicy['confirm']): string {
  switch (confirm) {
    case 'never':
      return base
    case 'non-owned':
      return `${base} Acting on a session the caller did not create requires confirm: true.`
    case 'always':
      return `${base} Every call requires confirm: true.`
  }
}

async function executeSessionUpdate(
  ctx: HostContext,
  rawArgs: unknown,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const args = asToolArgs(rawArgs)
  const controller = requireController(ctx)

  const sessionId = stringArg(args, 'session_id')
  if (sessionId === '') return sessionHubText('session_id is required')

  const denial = await authorize(sessionId, args, exec, policy, 'update')
  if (denial !== null) return denial

  const title = stringArg(args, 'title')
  const preset = stringArg(args, 'permission_preset')
  const workspaceRequest = workspaceRequestOf(args)
  const wantsPermission = preset !== ''
  const wantsModel = hasModelRequest(args)
  const wantsWorkspace = workspaceRequest !== undefined
  if (title === '' && !wantsModel && !wantsPermission && !wantsWorkspace) {
    return sessionHubText('nothing to update')
  }

  // A permission preset is validated before anything is applied: an unknown
  // name must not leave a rename or a model change behind it.
  if (wantsPermission) {
    const catalog = readPermissionCatalog(ctx)
    if (!isKnownPreset(catalog, preset)) {
      return sessionHubText(unknownPresetMessage(catalog, preset))
    }
  }

  // Resolve the model before applying anything: a resolution failure must not
  // leave a half-applied update behind. Resolution performs no side effects.
  const resolution = wantsModel ? await resolveModelSelection(controller, args) : null
  const modelError = resolution !== null && 'error' in resolution ? resolution.error : null

  // A model-only request with an unresolvable model has no successful change
  // to report, so surface the resolution error verbatim.
  if (title === '' && !wantsPermission && modelError !== null) return modelError

  let titleChange: TitleChangeView | undefined
  if (title !== '') {
    try {
      await controller.rename({ sessionId, title })
      titleChange = { value: title }
    } catch (error) {
      titleChange = { error: errorMessage(error) }
    }
  }

  let modelChange: ModelChangeView | undefined
  if (wantsModel) {
    if (resolution !== null && 'selection' in resolution) {
      const selection = resolution.selection
      try {
        await controller.selectModel({ sessionId, ...selection })
        modelChange = { value: renderModelSelection(selection) }
      } catch (error) {
        modelChange = { error: errorMessage(error) }
      }
    } else if (modelError !== null) {
      // The title (if any) was already applied above; report both outcomes so
      // the caller does not read a partial update as a total failure.
      modelChange = { error: modelError }
    }
  }

  // Each change is independent: a rejected preset still reports the title and
  // model outcomes that did succeed.
  let permission: PermissionOutcome | undefined
  if (wantsPermission) {
    const applied = await applyPermissionPreset(ctx, sessionId, preset, exec.signal)
    permission = permissionOutcome({ source: PermissionSource.Explicit, preset }, applied)
  }

  // Workspace membership is applied last and owns no early exit: its plan is
  // computed before any host call, so a rejected request changes nothing and
  // still reports alongside the changes above.
  let workspace: WorkspaceChangeView | undefined
  if (workspaceRequest !== undefined) {
    workspace = await applyWorkspaceMove(ctx, sessionId, workspaceRequest, controller, exec.signal)
  }

  const view: UpdatedSessionView = {
    sessionId,
    ...(titleChange === undefined ? {} : { title: titleChange }),
    ...(modelChange === undefined ? {} : { model: modelChange }),
    ...(permission === undefined ? {} : { permission }),
    ...(workspace === undefined ? {} : { workspace }),
  }
  return renderUpdated(view)
}

/**
 * Apply the `workspace` argument: detach from the groups the session leaves,
 * then attach it to the target group.
 *
 * A failure is reported, never thrown: the other changes of the same call have
 * already been applied. The rules decide the whole plan before the first host
 * call, so a refused request leaves the session in exactly the groups it was in.
 */
async function applyWorkspaceMove(
  ctx: HostContext,
  sessionId: string,
  requested: string,
  controller: SessionController,
  signal: AbortSignal | undefined,
): Promise<WorkspaceChangeView> {
  try {
    const memberships = findMemberships(ctx)
    const members = memberWorkspacesOf(memberships, sessionId)
    const target = requested === '' ? undefined : findMembership(memberships, requested)
    const item = await findSessionItem(controller, sessionId)

    const outcome = planWorkspaceMove({
      requested,
      target: target?.workspace ?? null,
      members: members.map((membership) => membership.workspace),
      sessionCwd: item === undefined ? '' : sessionCwd(item),
    })
    if ('error' in outcome) return { error: outcome.error }

    for (const left of outcome.detachFrom) {
      const membership = membershipOf(memberships, left)
      if (membership === undefined) continue
      await detachFrom(membership, sessionId, signal)
    }
    // `planWorkspaceMove` only returns `Attach` with a resolved target, so the
    // entity this call attaches through is the one the plan was built from.
    if (outcome.kind === WorkspaceMoveKind.Attach && target !== undefined) {
      await attachTo(target, sessionId, signal)
    }

    return {
      kind: outcome.kind,
      workspace: outcome.target === undefined ? '' : workspaceName(outcome.target),
      left:
        outcome.kind === WorkspaceMoveKind.Detach
          ? []
          : outcome.detachFrom.map((leftWorkspace) => workspaceName(leftWorkspace)),
    }
  } catch (error) {
    return { error: errorMessage(error) }
  }
}

async function executeSessionClose(
  ctx: HostContext,
  rawArgs: unknown,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const args = asToolArgs(rawArgs)
  const sessionId = stringArg(args, 'session_id')
  if (sessionId === '') return sessionHubText('session_id is required')

  // Self-close is decided by `allowSelf` (false by default) before any
  // confirmation check: `confirm: true` is not an escape hatch for it.
  const denial = await authorize(sessionId, args, exec, policy, 'close')
  if (denial !== null) return denial

  const workspaceController = requireWorkspaceController(ctx)
  try {
    await workspaceController.archiveSession({ sessionId, stopActivity: true })
  } catch (error) {
    return sessionHubText(`close failed: ${errorMessage(error)}`)
  }

  return renderClosed(sessionId)
}

async function executeSessionOpen(
  ctx: HostContext,
  rawArgs: unknown,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const args = asToolArgs(rawArgs)
  const sessionId = stringArg(args, 'session_id')
  if (sessionId === '') return sessionHubText('session_id is required')

  // Opening is harmless and `allowSelf` is not part of its documented policy.
  const denial = await authorize(sessionId, args, exec, policy, 'open')
  if (denial !== null) return denial

  const workspaceController = requireWorkspaceController(ctx)
  try {
    await workspaceController.unarchiveSession({ sessionId })
  } catch (error) {
    return sessionHubText(`open failed: ${errorMessage(error)}`)
  }

  return renderOpened(sessionId)
}

/** Run the shared target authorization; `null` means "allowed". */
async function authorize(
  sessionId: string,
  args: ToolArgs,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
  verb: 'update' | 'close' | 'open',
): Promise<string | null> {
  const allowSelf = verb === 'open' ? true : policy.allowSelf
  const result = await authorizeTarget({
    sessionId,
    callerId: callerIdOf(exec),
    targets: policy.targets,
    confirm: policy.confirm,
    allowSelf,
    confirmGiven: args.confirm,
    selfError:
      verb === 'close'
        ? sessionHubError(ErrorCode.SelfCloseForbidden, 'a session cannot close itself')
        : sessionHubError(ErrorCode.SelfTarget, `a session cannot ${verb} itself`),
  })
  return 'error' in result ? result.error : null
}

/** True when any model-selection argument carries a value. */
function hasModelRequest(args: ToolArgs): boolean {
  return (
    stringArg(args, 'model') !== '' ||
    stringArg(args, 'provider') !== '' ||
    stringArg(args, 'reasoning_effort') !== ''
  )
}

/**
 * The `workspace` argument, or `undefined` when the caller did not pass a string.
 *
 * Unlike every other string argument here, `''` is meaningful: it is the
 * explicit "leave every workspace group" request, so an absent value and an
 * empty one must stay distinguishable.
 */
function workspaceRequestOf(args: ToolArgs): string | undefined {
  const value = args.workspace
  return typeof value === 'string' ? value.trim() : undefined
}
