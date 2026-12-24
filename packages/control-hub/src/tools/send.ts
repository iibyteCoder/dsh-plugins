/**
 * Messaging session tools: `session_send`, `session_wake`, `session_wait`.
 *
 * The three tools are deliberately separate, mirroring the host's own
 * vocabulary: send only delivers, wake asks the target to process the message
 * now, and wait only waits for idle. Authorization is enforced here against
 * the plugin's owner index and the tool's own resolved policy before any host
 * action.
 *
 * Every tool is declared as a `defineTool` property map, so the host compiles
 * the JSON Schema from it and validates every call before the body runs.
 * `confirm` is part of that map only when the resolved policy can demand it.
 */
import { defineTool, type InferArgs, type ToolDefinition } from '@deepseek-ai/dsh-tools'

import type { ResolvedToolPolicy, SettingsReader } from '../config/resolve.js'
import { authorizeTarget } from '../domain/authorization.js'
import { clampTimeout, deliver, waitForIdle, wake } from '../domain/messaging.js'
import { renderWait } from '../format/renders.js'
import { readArchivedIds } from '../host/workspace-lookup.js'
import { ErrorCode, ToolName } from '../shared/enums.js'
import { controlHubError, controlHubText } from '../shared/errors.js'
import { callerIdOf } from '../shared/exec.js'
import {
  MESSAGING_TOOL_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  WAIT_TOOL_TIMEOUT_MS,
} from '../shared/limits.js'
import type {
  AuthorizedTarget,
  AuthorizationResult,
  HostContext,
  ToolExecContext,
} from '../shared/types.js'
import {
  coerceArguments,
  textOutput,
  withConfirm,
  withTolerantArguments,
  type BooleanParameter,
  type RequiredStringParameter,
} from './tool-definition.js'

const SESSION_SEND_DESCRIPTION = [
  'Deliver a message to another DeepSeek Harness session without waking it.',
  'The message is injected and the target is not started, and no reply is returned.',
  'Use session_wake when the target should process the message now.',
].join(' ')

const SESSION_WAKE_DESCRIPTION = [
  'Ask another DeepSeek Harness session to process a message now.',
  'A running session is steered at its next step boundary; an idle session gets a follow-up turn.',
].join(' ')

const SESSION_WAIT_DESCRIPTION = [
  'Wait for another DeepSeek Harness session to become idle and return its latest assistant reply.',
  'An archived session and a session that exists but is not loaded return immediately.',
  'A session id that neither the listing nor the session store knows is reported as SESSION_NOT_FOUND.',
  'This tool never asks for confirmation unless configured.',
].join(' ')

const SELF_TARGET_DESCRIPTION = 'Sending to itself is refused.'
const ARCHIVED_DESCRIPTION = 'An archived target must be restored with session_open first.'

/** Build the messaging session tools bound to a host context and config. */
export function createSendTools(ctx: HostContext, readSettings: SettingsReader): ToolDefinition[] {
  return [
    createSessionSendTool(ctx, readSettings),
    createSessionWakeTool(ctx, readSettings),
    createSessionWaitTool(ctx, readSettings),
  ]
}

function createSessionSendTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionSend]
  const parameters = messageParameters(policy, 'send to')
  const definition = defineTool({
    name: ToolName.SessionSend,
    description: messageDescription(SESSION_SEND_DESCRIPTION, policy),
    parameters,
    output: textOutput(),
    host: 'independent',
    timeoutMs: MESSAGING_TOOL_TIMEOUT_MS,
    async execute(args, exec) {
      return executeSessionSend(ctx, args, exec, readSettings().tools[ToolName.SessionSend])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

function createSessionWakeTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionWake]
  const parameters = messageParameters(policy, 'wake')
  const definition = defineTool({
    name: ToolName.SessionWake,
    description: messageDescription(SESSION_WAKE_DESCRIPTION, policy),
    parameters,
    output: textOutput(),
    host: 'independent',
    timeoutMs: MESSAGING_TOOL_TIMEOUT_MS,
    async execute(args, exec) {
      return executeSessionWake(ctx, args, exec, readSettings().tools[ToolName.SessionWake])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

/**
 * The parameter contract of `session_send` and `session_wake`.
 *
 * `confirm` exists only when the policy can demand it, so the declared map is
 * one type with an optional member and the builder below omits the argument
 * from the schema entirely for `confirm: never`.
 */
type MessageParameterMap = {
  readonly session_id: RequiredStringParameter
  readonly message: RequiredStringParameter
  readonly confirm?: BooleanParameter
}

/** The arguments `session_send` and `session_wake` accept. */
type MessageArguments = InferArgs<MessageParameterMap>

/** The parameter set shared by send and wake, with the verb its `confirm` text names. */
function messageParameters(policy: ResolvedToolPolicy, verb: string): MessageParameterMap {
  const parameters: MessageParameterMap = {
    session_id: {
      type: 'string',
      description: 'Session id to target.',
      required: true,
    },
    message: {
      type: 'string',
      description: 'Message text to deliver.',
      required: true,
    },
  }
  return withConfirm(parameters, policy.confirm, verb)
}

/**
 * The parameter contract of `session_wait`.
 *
 * `confirm` exists only when the policy can demand it, so the declared map is
 * one type with an optional member instead of two shapes; the builder below
 * omits the argument from the schema entirely for `confirm: never`.
 */
type SessionWaitParameterMap = {
  readonly session_id: {
    readonly type: 'string'
    readonly description: string
    readonly required: true
  }
  readonly timeout_ms: {
    readonly type: 'integer'
    readonly description: string
    readonly default: number
  }
  readonly confirm?: {
    readonly type: 'boolean'
    readonly description: string
  }
}

/** The arguments `session_wait` accepts, as its declared schema types them. */
type SessionWaitArguments = InferArgs<SessionWaitParameterMap>

/** The `confirm` guidance of `session_wait`, which the resolved policy decides. */
function waitConfirmDescription(policy: ResolvedToolPolicy): string {
  return policy.confirm === 'always'
    ? 'Must be true to wait on any session.'
    : 'Must be true to wait on a session the caller did not create.'
}

/** The parameter contract of `session_wait`; the timeout default and `confirm` come from the config. */
function sessionWaitParameters(policy: ResolvedToolPolicy): SessionWaitParameterMap {
  const parameters: SessionWaitParameterMap = {
    session_id: {
      type: 'string',
      description: 'Session id to wait for.',
      required: true,
    },
    timeout_ms: {
      type: 'integer',
      description: `Maximum wait in milliseconds (default ${policy.timeoutMaxMs}, clamped to ${MIN_TIMEOUT_MS}..${policy.timeoutMaxMs}).`,
      default: policy.timeoutMaxMs,
    },
  }
  if (policy.confirm === 'never') return parameters
  return { ...parameters, confirm: { type: 'boolean', description: waitConfirmDescription(policy) } }
}

function createSessionWaitTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionWait]
  const parameters = sessionWaitParameters(policy)
  const definition = defineTool({
    name: ToolName.SessionWait,
    description: SESSION_WAIT_DESCRIPTION,
    parameters,
    output: textOutput(),
    host: 'independent',
    timeoutMs: WAIT_TOOL_TIMEOUT_MS,
    async execute(args, exec) {
      return executeSessionWait(ctx, args, exec, readSettings().tools[ToolName.SessionWait])
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

/** Append the policy-dependent guidance to a static description. */
function messageDescription(base: string, policy: ResolvedToolPolicy): string {
  const parts = [base]
  if (!policy.allowSelf) parts.push(SELF_TARGET_DESCRIPTION)
  if (!policy.allowArchived) parts.push(ARCHIVED_DESCRIPTION)
  if (policy.confirm === 'non-owned') {
    parts.push('Acting on a session the caller did not create requires confirm: true.')
  } else if (policy.confirm === 'always') {
    parts.push('Every call requires confirm: true.')
  }
  return parts.join(' ')
}

async function executeSessionSend(
  ctx: HostContext,
  args: MessageArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')
  const message = args.message
  if (message === '') return controlHubText('message is required')

  const target = await authorizedTarget(ctx, sessionId, args.confirm, exec, policy, policy.allowSelf, true)
  if ('error' in target) return target.error

  const result = await deliver(ctx, {
    sessionId,
    text: message,
    senderId: target.callerId,
    attribution: policy.attribution,
    ...(exec.signal === undefined ? {} : { signal: exec.signal }),
  })
  return result.text
}

async function executeSessionWake(
  ctx: HostContext,
  args: MessageArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')
  const message = args.message
  if (message === '') return controlHubText('message is required')

  const target = await authorizedTarget(ctx, sessionId, args.confirm, exec, policy, policy.allowSelf, true)
  if ('error' in target) return target.error

  const result = await wake(ctx, {
    sessionId,
    text: message,
    senderId: target.callerId,
    attribution: policy.attribution,
    whenRunning: policy.whenRunning,
    ...(exec.signal === undefined ? {} : { signal: exec.signal }),
  })
  return result.text
}

async function executeSessionWait(
  ctx: HostContext,
  args: SessionWaitArguments,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
): Promise<string> {
  const sessionId = args.session_id
  if (sessionId === '') return controlHubText('session_id is required')

  const target = await authorizedTarget(ctx, sessionId, args.confirm, exec, policy, true, false)
  if ('error' in target) return target.error

  const timeoutMs = effectiveTimeout(policy, args.timeout_ms)
  const result = await waitForIdle(ctx, sessionId, timeoutMs, {
    readReply: policy.reply,
    ...(exec.signal === undefined ? {} : { signal: exec.signal }),
  })
  // Failures of the wait itself (`WAIT_TIMEOUT`, `SESSION_NOT_FOUND`) are
  // rendered by `renderWait` as coded error text, so a caller never mistakes a
  // missing session for the success state "idle but not loaded".
  return renderWait(sessionId, result.status, timeoutMs, result.reply, policy.replyMaxChars)
}

/**
 * Validate the parts shared by send, wake and wait, in the documented order:
 * self-target (`allowSelf`), ownership (`targets`), `confirm`, then the
 * archive gate (`allowArchived`) for the two tools that deliver messages.
 */
async function authorizedTarget(
  ctx: HostContext,
  sessionId: string,
  confirmGiven: unknown,
  exec: ToolExecContext,
  policy: ResolvedToolPolicy,
  allowSelf: boolean,
  enforceArchive: boolean,
): Promise<AuthorizationResult> {
  const callerId = callerIdOf(exec)

  const denial = await authorizeTarget({
    sessionId,
    callerId,
    targets: policy.targets,
    confirm: policy.confirm,
    allowSelf,
    confirmGiven,
    selfError: controlHubError(ErrorCode.SelfTarget, 'a session cannot send a message to itself'),
  })
  if ('error' in denial) return { error: denial.error }

  if (enforceArchive && !policy.allowArchived && readArchivedIds(ctx).includes(sessionId)) {
    return {
      error: controlHubError(
        ErrorCode.SessionArchived,
        `session "${sessionId}" is archived; call session_open first`,
      ),
    }
  }

  const authorizedTarget: AuthorizedTarget = { sessionId, callerId }
  return authorizedTarget
}

/** Clamp the requested wait budget into `[MIN_TIMEOUT_MS, timeoutMaxMs]`. */
function effectiveTimeout(policy: ResolvedToolPolicy, requested: number | undefined): number {
  const cap = policy.timeoutMaxMs
  const budget = requested === undefined ? cap : clampTimeout(requested)
  return Math.min(cap, Math.max(MIN_TIMEOUT_MS, budget))
}
