/**
 * Mutating session tools: `session_update`, `session_close`, `session_open`.
 *
 * Authorization is enforced here against the plugin's owner index, before any
 * host change is attempted. Each tool reads its own resolved policy for
 * `targets`, `confirm` and (where it applies) `allowSelf`. The tools never
 * throw: every failure is rendered as `control-hub: ...` text so a misbehaving
 * call cannot take down the agent.
 *
 * The parameters are declared once as a `defineTool` property map, so the host
 * compiles the JSON Schema from it and validates every call before the body
 * runs. `confirm` is part of that map only when the resolved policy can demand
 * it.
 */
import {
  defineTool,
  type InferArgs,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedToolPolicy, SettingsReader } from '../config/resolve.js'
import { authorizeTarget } from '../domain/authorization.js'
import { hasModelRequest, resolveModelSelection } from '../domain/model-selection.js'
import { unknownPresetMessage } from '../domain/permission.js'
import { applySessionChanges } from '../domain/session-changes.js'
import { planWorkspaceMove } from '../domain/workspace-move.js'
import {
  renderClosed,
  renderOpened,
  renderUpdated,
  workspaceName,
} from '../format/renders.js'
import type { SessionController } from '../host/contracts.js'
import { isKnownPreset, readPermissionCatalog } from '../host/permission.js'
import { sessionCwd } from '../host/session-fields.js'
import { findSessionItem } from '../host/session-store.js'
import { requireController, requireWorkspaceController } from '../host/services.js'
import {
  attachTo,
  detachFrom,
  findMembership,
  findMemberships,
  memberWorkspacesOf,
  membershipOf,
} from '../host/workspace-membership.js'
import { asToolArgs } from '../shared/args.js'
import {
  ChangeKind,
  ErrorCode,
  PermissionSource,
  ToolName,
  WorkspaceMoveKind,
} from '../shared/enums.js'
import { errorMessage, controlHubError, controlHubText } from '../shared/errors.js'
import { callerIdOf } from '../shared/exec.js'
import type {
  ChangeView,
  HostContext,
  ToolExecContext,
  UpdatedSessionView,
  WorkspaceChangeView,
} from '../shared/types.js'
import {
  coerceArguments,
  textOutput,
  withConfirm,
  withTolerantArguments,
  type BooleanParameter,
  type RequiredStringParameter,
  type StringParameter,
} from './tool-definition.js'

const SESSION_UPDATE_DESCRIPTION =
  'Update an existing DeepSeek Harness session: rename it, select its model, switch its permission preset and/or move it between workspace groups.'

const SESSION_CLOSE_DESCRIPTION = [
  'Close a DeepSeek Harness session by archiving it and stopping its activity.',
  'Restore it later with session_open.',
].join(' ')

const SESSION_OPEN_DESCRIPTION = [
  'Restore a previously closed (archived) DeepSeek Harness session. It is idempotent.',
].join(' ')

/**
 * The parameter contract of `session_update`.
 *
 * `confirm` exists only when the policy can demand it, so the declared map is
 * one type with an optional member; the builder below omits the argument from
 * the schema entirely for `confirm: never`.
 */
type SessionUpdateParameterMap = {
  readonly session_id: RequiredStringParameter
  readonly title: StringParameter
  readonly model: StringParameter
  readonly provider: StringParameter
  readonly reasoning_effort: StringParameter
  readonly permission_preset: StringParameter
  readonly workspace: StringParameter
  readonly confirm?: BooleanParameter
}

/** The arguments `session_update` accepts, as its declared schema types them. */
type SessionUpdateArguments = InferArgs<SessionUpdateParameterMap>

/** The parameter contract of `session_close` and `session_open`. */
type SessionTargetParameterMap = {
  readonly session_id: RequiredStringParameter
  readonly confirm?: BooleanParameter
}

/** The arguments `session_close` and `session_open` accept. */
type SessionTargetArguments = InferArgs<SessionTargetParameterMap>

/** Build the mutating session tools bound to a host context and config. */
export function createManageTools(ctx: HostContext, readSettings: SettingsReader): ToolDefinition[] {
  return [
    createSessionUpdateTool(ctx, readSettings),
    createSessionCloseTool(ctx, readSettings),
    createSessionOpenTool(ctx, readSettings),
  ]
}

function createSessionUpdateTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionUpdate]
  const parameters = sessionUpdateParameters(policy)
  const definition = defineTool({
    name: ToolName.SessionUpdate,
    description: withConfirmHint(SESSION_UPDATE_DESCRIPTION, policy.confirm),
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeSessionUpdate(ctx, args, exec, readSettings().tools[ToolName.SessionUpdate])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => readUpdateArguments(parameters, rawArgs))
}

/**
 * The parameter set of `session_update`.
 *
 * `workspace` deliberately has no `enum`: the empty string is the request to
 * leave every group, which only the tool body can tell apart from "not
 * provided".
 */
function sessionUpdateParameters(policy: ResolvedToolPolicy): SessionUpdateParameterMap {
  const parameters: SessionUpdateParameterMap = {
    session_id: {
      type: 'string',
      description: 'Session id to update.',
      required: true,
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
  return withConfirm(parameters, policy.confirm, 'update')
}

/**
 * Decode the arguments of `session_update`.
 *
 * The shared decoder reads a blank string as "not provided", but for
 * `workspace` the blank string is a request of its own — it moves the session
 * out of every group — so that one argument is read from the raw call again
 * after decoding. Every other member keeps the shared tolerance.
 */
function readUpdateArguments(
  parameters: SessionUpdateParameterMap,
  rawArgs: unknown,
): SessionUpdateArguments {
  const decoded = coerceArguments(parameters, rawArgs)
  const workspace = rawWorkspaceArgument(rawArgs)
  return workspace === '' ? { ...decoded, workspace } : decoded
}

/** The raw `workspace` argument, trimmed; `undefined` when the call passed no string. */
function rawWorkspaceArgument(rawArgs: unknown): string | undefined {
  const value = asToolArgs(rawArgs).workspace
  return typeof value === 'string' ? value.trim() : undefined
}

function createSessionCloseTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionClose]
  const parameters = sessionTargetParameters(policy, 'close', 'Session id to close.')
  const definition = defineTool({
    name: ToolName.SessionClose,
    description: withConfirmHint(SESSION_CLOSE_DESCRIPTION, policy.confirm),
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeSessionClose(ctx, args, exec, readSettings().tools[ToolName.SessionClose])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createSessionOpenTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionOpen]
  const parameters = sessionTargetParameters(
    policy,
    'open',
    'Session id to restore from the archive.',
  )
  const definition = defineTool({
    name: ToolName.SessionOpen,
    description: withConfirmHint(SESSION_OPEN_DESCRIPTION, policy.confirm),
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      return executeSessionOpen(ctx, args, exec, readSettings().tools[ToolName.SessionOpen])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

/** The one-target parameter set shared by `session_close` and `session_open`. */
function sessionTargetParameters(
  policy: ResolvedToolPolicy,
  verb: string,
  description: string,
): SessionTargetParameterMap {
  const parameters: SessionTargetParameterMap = {
    session_id: { type: 'string', description, required: true },
  }
  return withConfirm(parameters, policy.confirm, verb)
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
  args: SessionUpdateArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const controller = requireController(ctx)

  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')

  const denial = await authorize(sessionId, args.confirm, exec, policy, 'update')
  if (denial !== null) return denial

  const title = args.title ?? ''
  const preset = args.permission_preset ?? ''
  const workspaceRequest = args.workspace
  const wantsPermission = preset !== ''
  const wantsModel = hasModelRequest(args)
  const wantsWorkspace = workspaceRequest !== undefined
  if (title === '' && !wantsModel && !wantsPermission && !wantsWorkspace) {
    return controlHubText('nothing to update')
  }

  // A permission preset is validated before anything is applied: an unknown
  // name must not leave a rename or a model change behind it.
  if (wantsPermission) {
    const catalog = readPermissionCatalog(ctx)
    if (!isKnownPreset(catalog, preset)) {
      return controlHubText(unknownPresetMessage(catalog, preset))
    }
  }

  // Resolve the model before applying anything: a resolution failure must not
  // leave a half-applied update behind. Resolution performs no side effects and
  // is decided here because the caller needs the answer before it decides
  // whether the request can be reported as a change list at all.
  const model = wantsModel ? await resolveModelSelection(ctx, args) : null
  const modelError = model !== null && 'error' in model ? model.error : null

  // A model-only request with an unresolvable model has no successful change
  // to report, so surface the resolution error verbatim.
  if (title === '' && !wantsPermission && modelError !== null) return modelError

  // The shared pipeline applies title, model and permission and reports each
  // outcome on its own line: a rejected preset still reports the title and
  // model outcomes that did succeed.
  const changes = await applySessionChanges(
    ctx,
    controller,
    sessionId,
    {
      title,
      model,
      permission: wantsPermission ? { source: PermissionSource.Explicit, preset } : null,
    },
    { signal: exec.signal },
  )

  // Workspace membership is applied last and owns no early exit: its plan is
  // computed before any host call, so a rejected request changes nothing and
  // still reports alongside the changes above.
  let workspace: WorkspaceChangeView | undefined
  if (workspaceRequest !== undefined) {
    workspace = await applyWorkspaceMove(ctx, sessionId, workspaceRequest, controller, exec.signal)
  }

  const view: UpdatedSessionView = {
    sessionId,
    title: changes.title,
    model: changes.model,
    permission: changes.permission,
    ...(workspace === undefined ? {} : { workspace }),
  }
  return renderUpdated(view, hasFailedChange(view))
}

/**
 * Whether any requested change of an update failed.
 *
 * Every change the result reports participates — title, model, permission and
 * workspace membership — because the header is the only place that turns a list
 * of per-change lines into one verdict. A workspace failure counts: the host
 * refuses an attach when the workspace path is not the session cwd, and that
 * refusal must not read as an applied update just because a rename succeeded.
 */
function hasFailedChange(view: UpdatedSessionView): boolean {
  return (
    isFailedChange(view.title) ||
    isFailedChange(view.model) ||
    (view.permission !== undefined && !view.permission.applied) ||
    (view.workspace !== undefined && 'error' in view.workspace)
  )
}

/** True when the host (or the plan) refused this change. */
function isFailedChange(change: ChangeView<unknown>): boolean {
  return change.kind === ChangeKind.Failed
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
  args: SessionTargetArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')

  // Self-close is decided by `allowSelf` (false by default) before any
  // confirmation check: `confirm: true` is not an escape hatch for it.
  const denial = await authorize(sessionId, args.confirm, exec, policy, 'close')
  if (denial !== null) return denial

  const workspaceController = requireWorkspaceController(ctx)
  try {
    await workspaceController.archiveSession({ sessionId, stopActivity: true })
  } catch (error) {
    return controlHubText(`close failed: ${errorMessage(error)}`)
  }

  return renderClosed(sessionId)
}

async function executeSessionOpen(
  ctx: HostContext,
  args: SessionTargetArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')

  // Opening is harmless and `allowSelf` is not part of its documented policy.
  const denial = await authorize(sessionId, args.confirm, exec, policy, 'open')
  if (denial !== null) return denial

  const workspaceController = requireWorkspaceController(ctx)
  try {
    await workspaceController.unarchiveSession({ sessionId })
  } catch (error) {
    return controlHubText(`open failed: ${errorMessage(error)}`)
  }

  return renderOpened(sessionId)
}

/** Run the shared target authorization; `null` means "allowed". */
async function authorize(
  sessionId: string,
  confirmGiven: boolean | undefined,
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
    confirmGiven,
    selfError:
      verb === 'close'
        ? controlHubError(ErrorCode.SelfCloseForbidden, 'a session cannot close itself')
        : controlHubError(ErrorCode.SelfTarget, `a session cannot ${verb} itself`),
  })
  return 'error' in result ? result.error : null
}
