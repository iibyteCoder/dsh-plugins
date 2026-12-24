/**
 * `session_create`: create a session, optionally record ownership, then apply
 * the optional title/model/permission changes and the initial task.
 *
 * Creating the session is the only step that can fail the call: every later
 * step reports its own failure on its own line. The change pipeline in
 * `domain/session-changes.ts` owns that rule, so `session_update` cannot report
 * the same change differently. The parameters are declared once as a
 * `defineTool` property map, so the host compiles the JSON Schema from it and
 * validates every call before the body runs; the configured policy decides
 * which members exist, and therefore also which changes can be requested.
 */
import {
  defineTool,
  type InferArgs,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings, ResolvedToolPolicy, SettingsReader, WorkspacePolicy } from '../config/resolve.js'
import { isCwdAllowed, matchesAllowList } from '../domain/visibility.js'
import { resolveModelSelection } from '../domain/model-selection.js'
import { resolvePermissionSource, unknownPresetMessage } from '../domain/permission.js'
import { applySessionChanges } from '../domain/session-changes.js'
import type { PermissionChangeDecision } from '../domain/session-changes.js'
import { wake } from '../domain/messaging.js'
import { renderCreated } from '../format/renders.js'
import { recordOwner } from '../host/owner-index.js'
import {
  currentPresetOf,
  isKnownPreset,
  readPermissionCatalog,
} from '../host/permission.js'
import { findSessionItem } from '../host/session-store.js'
import { findWorkspace, loadWorkspaces, workspaceForCwd } from '../host/workspace-lookup.js'
import { readServices, requireController } from '../host/services.js'
import type {
  SessionController,
  SessionCreateRequest,
  SessionCreateValue,
  WorkspaceSummary,
} from '../host/contracts.js'
import { nonEmptyString, textOrDash } from '../shared/args.js'
import { ToolName } from '../shared/enums.js'
import { errorMessage, controlHubText } from '../shared/errors.js'
import { callerCwdOf, callerIdOf } from '../shared/exec.js'
import { cwdKey, normalizeCwd } from '../shared/paths.js'
import type {
  CreatedSessionView,
  DeliveryResult,
  HostContext,
  ToolExecContext,
} from '../shared/types.js'
import {
  coerceArguments,
  textOutput,
  withTolerantArguments,
  type ConditionalStringParameter,
  type StringParameter,
} from './tool-definition.js'

const SESSION_CREATE_DESCRIPTION = [
  'Create a new DeepSeek Harness session, optionally inside a workspace or at a specific cwd, and record the calling session as its owner.',
  'The initial task is delivered to the new session and starts it immediately.',
  'Returns the new session id.',
].join(' ')

const REQUIRED_MESSAGE_DESCRIPTION =
  'Initial task delivered to the new session; it starts the session immediately.'

const OPTIONAL_MESSAGE_DESCRIPTION =
  'Optional initial task; when present it starts the new session immediately.'

const NOT_RECORDED = '未记录（ownership.record 已关闭）'

/** Where `session_create` will put the new session, after policy resolution. */
export interface CreateTarget {
  readonly kind: 'workspace' | 'cwd' | 'default'
  readonly workspace?: WorkspaceSummary
  readonly cwd: string
  readonly description: string
}

/**
 * The outcome of resolving where the new session goes.
 *
 * A discriminated union rather than `CreateTarget | { error: string }`: `ok` is
 * what lets the caller narrow to the target or to the already-rendered failure
 * without probing for a property only one branch carries.
 */
export type CreateTargetResolution =
  | { readonly ok: true; readonly target: CreateTarget }
  | { readonly ok: false; readonly error: string }

/**
 * The parameter contract of `session_create`.
 *
 * `title` and the model members only exist when the policy allows them, so they
 * are declared optional: one map describes both schemas, and the builder below
 * reflects the policy into the schema the host enforces.
 */
type SessionCreateParameterMap = {
  readonly workspace: StringParameter
  readonly cwd: StringParameter
  readonly agent_preset: StringParameter
  readonly message: ConditionalStringParameter
  readonly permission_preset: StringParameter
  readonly title?: StringParameter
  readonly model?: StringParameter
  readonly provider?: StringParameter
  readonly reasoning_effort?: StringParameter
}

/** The arguments `session_create` accepts, as its declared schema types them. */
type SessionCreateArguments = InferArgs<SessionCreateParameterMap>

/** The model-selection members of `session_create`, present only with `allowModel`. */
interface ModelParameterSet {
  readonly model: StringParameter
  readonly provider: StringParameter
  readonly reasoning_effort: StringParameter
}

/** Build the `session_create` tool bound to a host context and config. */
export function createSessionCreateTool(
  ctx: HostContext,
  readSettings: SettingsReader,
): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionCreate]
  const parameters = sessionCreateParameters(policy)
  const description =
    policy.task === 'optional'
      ? `${SESSION_CREATE_DESCRIPTION} The initial task is optional; when omitted the session is not started.`
      : SESSION_CREATE_DESCRIPTION
  const definition = defineTool({
    name: ToolName.SessionCreate,
    description,
    parameters,
    output: textOutput(),
    host: 'independent',
    async execute(args, exec) {
      const settings = readSettings()
      return executeSessionCreate(ctx, settings, settings.tools[ToolName.SessionCreate], args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

/**
 * The parameter set allowed by `allowTitle` / `allowModel`.
 *
 * The optional members are spread in, so an argument the policy disables is
 * absent from the schema the host enforces — and, because
 * {@link coerceArguments} only decodes declared arguments, absent from what the
 * body can see as well.
 */
function sessionCreateParameters(policy: ResolvedToolPolicy): SessionCreateParameterMap {
  return {
    workspace: {
      type: 'string',
      description: 'Workspace id, title, or path. Mutually exclusive with cwd.',
    },
    cwd: {
      type: 'string',
      description: 'Directory for the new session. Mutually exclusive with workspace.',
    },
    agent_preset: {
      type: 'string',
      description: 'Agent preset passed to the host create request.',
    },
    message: messageParameter(policy),
    permission_preset: {
      type: 'string',
      description: 'Permission preset for the new session (see the host /permission command). Defaults to inheriting the calling session\'s preset.',
    },
    ...(policy.allowTitle
      ? {
          title: {
            type: 'string',
            description: 'Title to apply right after the session is created.',
          },
        }
      : {}),
    ...(policy.allowModel ? MODEL_PARAMETERS : {}),
  }
}

/**
 * The `message` argument: required, optional or absent per `policy.task`.
 *
 * `required: true` is what the host enforces and what makes a blank value
 * materialize as `''`, so the body can report its own "message is required"
 * text instead of the host's generic missing-property message.
 */
function messageParameter(policy: ResolvedToolPolicy): ConditionalStringParameter {
  return policy.task === 'required'
    ? { type: 'string', description: REQUIRED_MESSAGE_DESCRIPTION, required: true }
    : { type: 'string', description: OPTIONAL_MESSAGE_DESCRIPTION }
}

/** The model-selection arguments of `session_create`. */
const MODEL_PARAMETERS: ModelParameterSet = {
  model: {
    type: 'string',
    description: 'Model id to select after creation. Resolved against the model catalog when provider is omitted.',
  },
  provider: {
    type: 'string',
    description: 'Provider id for model. Requires model.',
  },
  reasoning_effort: {
    type: 'string',
    description: 'Reasoning effort for the selected model. Requires model.',
  },
}

async function executeSessionCreate(
  ctx: HostContext,
  settings: ResolvedSettings,
  policy: ResolvedToolPolicy,
  args: SessionCreateArguments,
  exec: ToolExecContext,
): Promise<string> {
  const controller = requireController(ctx)

  const message = args.message ?? ''
  if (policy.task === 'required' && message === '') {
    return controlHubText('message is required')
  }

  const workspaceArg = args.workspace ?? ''
  const cwdArg = args.cwd ?? ''
  if (workspaceArg !== '' && cwdArg !== '') {
    return controlHubText('workspace and cwd are mutually exclusive')
  }

  const callerCwd = normalizeCwd(callerCwdOf(exec))
  const resolution = await resolveTarget(ctx, workspaceArg, cwdArg, callerCwd)
  if (!resolution.ok) return resolution.error
  const target = resolution.target

  const policyError = await checkWorkspacePolicy(ctx, policy.workspace, settings, target, callerCwd)
  if (policyError !== null) return policyError

  // The host registers a new session in `workspace.sessionIds` only when the
  // create request names a workspace, so a cwd target that belongs to one is
  // sent as that workspace instead of as a bare cwd.
  const owningWorkspace =
    target.kind === 'workspace' || target.cwd === ''
      ? undefined
      : workspaceForCwd(target.cwd, loadWorkspaces(readServices(ctx).workspaces))
  const owningWorkspaceId = typeof owningWorkspace?.id === 'string' ? owningWorkspace.id : ''

  const request: SessionCreateRequest = {}
  if (target.kind === 'workspace') {
    request.workspaceId = typeof target.workspace?.id === 'string' ? target.workspace.id : ''
  } else if (owningWorkspaceId !== '') {
    request.workspaceId = owningWorkspaceId
  } else if (target.cwd !== '') {
    request.cwd = target.cwd
  }

  const agentPreset = args.agent_preset ?? ''
  if (agentPreset !== '') request.agentPreset = agentPreset

  let created: SessionCreateValue | undefined
  try {
    created = await controller.create(request)
  } catch (error) {
    return controlHubText(`create failed: ${errorMessage(error)}`)
  }

  const sessionId = nonEmptyString(created?.sessionId)
  if (sessionId === '') return controlHubText('create failed: host returned no session id')

  const callerId = callerIdOf(exec)
  const owner = settings.ownership.record
    ? await recordOwnership(sessionId, callerId)
    : NOT_RECORDED

  // Every optional change is decided here — policy, model catalog, caller
  // preset — and applied by the shared pipeline, which reports each outcome on
  // its own line. The session already exists, so a failed change must never turn
  // the create result into a failure.
  const title = policy.allowTitle ? (args.title ?? '') : ''
  const model = policy.allowModel ? await resolveModelSelection(ctx, args) : null
  const permission = await decideCreatePermission(ctx, settings, args, exec, controller)
  const changes = await applySessionChanges(
    ctx,
    controller,
    sessionId,
    { title, model, permission },
    { signal: exec.signal },
  )

  // The initial task is delivered after rename/model selection so the first
  // turn already sees the intended title and model.
  const started =
    message === '' ? '未提供初始任务（未唤醒）' : await deliverInitialTask(ctx, policy, sessionId, message, callerId)

  const view: CreatedSessionView = {
    sessionId,
    workspace: textOrDash((target.workspace ?? owningWorkspace)?.title),
    cwd: target.kind === 'workspace' ? '-' : target.cwd === '' ? '-' : target.cwd,
    agentPreset: presetLabel(created, agentPreset),
    owner,
    title: changes.title,
    model: changes.model,
    permission: changes.permission,
    started,
  }
  return renderCreated(view)
}

/**
 * Decide the new session's permission change, or why it must be refused.
 *
 * `null` when nothing decides it: `PermissionSource.Unspecified` means the
 * plugin leaves the host default alone, so the create result stays exactly as
 * it was before this capability existed. Applying the decided change — and
 * switching the preset before the first turn — is the job of the shared
 * pipeline.
 */
async function decideCreatePermission(
  ctx: HostContext,
  settings: ResolvedSettings,
  args: SessionCreateArguments,
  exec: ToolExecContext,
  controller: SessionController,
): Promise<PermissionChangeDecision> {
  const explicitPreset = args.permission_preset ?? ''
  const catalog = readPermissionCatalog(ctx)

  // A name the host does not advertise is reported without asking the host:
  // applying it could only produce the same rejection, or a silent no-op.
  if (explicitPreset !== '' && !isKnownPreset(catalog, explicitPreset)) {
    return { preset: explicitPreset, error: unknownPresetMessage(catalog, explicitPreset) }
  }

  const rules = settings.permission
  // Reading the creator's preset costs a full listing, so it is only read when
  // inheritance is on and no explicit argument already overrode it.
  const creatorPreset = rules.inherit && explicitPreset === ''
    ? await creatorPresetOf(controller, exec)
    : ''
  const resolution = resolvePermissionSource({
    explicitPreset,
    inherit: rules.inherit,
    defaultPreset: rules.defaultPreset,
    creatorPreset,
  })
  return resolution.preset === '' ? null : resolution
}

/** The current preset of the calling session, or `''` when it cannot be read. */
async function creatorPresetOf(
  controller: SessionController,
  exec: ToolExecContext,
): Promise<string> {
  const callerId = callerIdOf(exec)
  if (callerId === '') return ''
  const item = await findSessionItem(controller, callerId)
  return item === undefined ? '' : currentPresetOf(item)
}

/** Resolve the requested target, or report the existing validation errors. */
async function resolveTarget(
  ctx: HostContext,
  workspaceArg: string,
  cwdArg: string,
  callerCwd: string,
): Promise<CreateTargetResolution> {
  if (workspaceArg !== '') {
    const workspace = findWorkspace(ctx, workspaceArg)
    if (workspace === null) {
      return { ok: false, error: controlHubText(`workspace "${workspaceArg}" not found`) }
    }
    return {
      ok: true,
      target: {
        kind: 'workspace',
        workspace,
        cwd: typeof workspace.path === 'string' ? normalizeCwd(workspace.path) : '',
        description: `workspace "${workspaceArg}"`,
      },
    }
  }

  if (cwdArg !== '') {
    const cwd = normalizeCwd(cwdArg)
    return { ok: true, target: { kind: 'cwd', cwd, description: `cwd "${cwd}"` } }
  }

  return {
    ok: true,
    target: {
      kind: 'default',
      cwd: callerCwd,
      description: callerCwd === '' ? 'the caller cwd' : `the caller cwd "${callerCwd}"`,
    },
  }
}

/**
 * Enforce the configured `workspace` policy.
 *
 * `same` requires the target cwd to equal the caller cwd, including the
 * default target. `allowlist` requires the target (workspace, explicit cwd, or
 * the inherited caller cwd) to live inside a workspace named by
 * `filters.allowWorkspaces`.
 */
async function checkWorkspacePolicy(
  ctx: HostContext,
  policy: WorkspacePolicy,
  settings: ResolvedSettings,
  target: CreateTarget,
  callerCwd: string,
): Promise<string | null> {
  if (policy === 'any') return null

  if (policy === 'same') {
    if (cwdKey(callerCwd) === '') {
      return controlHubText('workspace policy "same" requires a caller cwd')
    }
    if (target.cwd === '' || cwdKey(target.cwd) !== cwdKey(callerCwd)) {
      return controlHubText(`workspace policy "same" only allows ${targetDescriptionOfCallerCwd(callerCwd)}`)
    }
    return null
  }

  // allowlist
  if (settings.filters.allowWorkspaces.length === 0) {
    return controlHubText('workspace policy "allowlist" has no allowed workspaces configured')
  }

  if (target.kind === 'workspace') {
    const workspace = target.workspace
    if (workspace !== undefined && matchesAllowList(workspace, settings.filters.allowWorkspaces)) {
      return null
    }
    return controlHubText(`workspace policy "allowlist" does not allow ${target.description}`)
  }

  const workspaces = loadWorkspaces(readServices(ctx).workspaces)
  if (isCwdAllowed(target.cwd, settings.filters.allowWorkspaces, workspaces)) return null
  return controlHubText(`workspace policy "allowlist" does not allow ${target.description}`)
}

function targetDescriptionOfCallerCwd(callerCwd: string): string {
  return callerCwd === '' ? 'the caller cwd' : `the caller cwd "${callerCwd}"`
}

/**
 * Deliver the initial task to the freshly created session.
 *
 * Wake semantics are used (`followup` on the idle new session) so the session
 * starts working immediately instead of waiting for a later turn.
 */
async function deliverInitialTask(
  ctx: HostContext,
  policy: ResolvedToolPolicy,
  sessionId: string,
  message: string,
  callerId: string,
): Promise<string> {
  let result: DeliveryResult
  try {
    result = await wake(ctx, {
      sessionId,
      text: message,
      senderId: callerId,
      attribution: policy.attribution,
      whenRunning: policy.whenRunning,
    })
  } catch (error) {
    result = { ok: false, text: controlHubText(`send failed: ${errorMessage(error)}`) }
  }
  return result.ok ? '已投递初始任务' : `失败（${result.text}）`
}

/**
 * Persist the caller → new session relationship.
 *
 * A missing caller id is not an error: the session was still created, so the
 * result only says ownership is unknown.
 */
async function recordOwnership(sessionId: string, callerId: string): Promise<string> {
  if (callerId === '') return '未知（调用方会话 id 不可用）'
  try {
    await recordOwner(sessionId, callerId)
    return 'self'
  } catch (error) {
    return `记录失败（${errorMessage(error)}）`
  }
}

function presetLabel(created: SessionCreateValue | undefined, requested: string): string {
  const resolved = created?.agentPreset
  if (typeof resolved === 'string' && resolved !== '') return resolved
  return requested === '' ? '-' : requested
}
