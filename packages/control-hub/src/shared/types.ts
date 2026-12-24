/**
 * Data models shared by every layer.
 *
 * Host payloads cross the plugin boundary as `unknown` and are narrowed by the
 * accessors in `host/`; the interfaces here describe only the plugin's own
 * contracts (views, results, options) so no layer leaks an anonymous shape.
 */
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { WhenRunningPolicy } from '../config/resolve.js'
import type {
  ChangeKind,
  MessageKind,
  PermissionSource,
  SessionEventKind,
  SessionStatus,
  WaitOutcome,
  WorkspaceAttribution,
  WorkspaceMoveKind,
} from './enums.js'

/** The single host capability `apply` requires through `inject`. */
export interface ToolRegistrar {
  register(tool: ToolDefinition): unknown
}

/**
 * The parts of a Cordis context the plugin touches.
 *
 * `tools` is declared in `inject` and may be read as a property; every other
 * service must go through `get`. Both stay optional so a plain test object
 * degrades to "service unavailable" instead of throwing.
 */
export interface HostContext {
  readonly get?: (name: string) => unknown
  readonly tools?: ToolRegistrar
}

/** Session metadata exposed on the calling agent at tool execution time. */
export interface ToolExecSession {
  readonly header?: ToolExecHeader
}

export interface ToolExecHeader {
  readonly cwd?: unknown
}

/** The calling agent, as far as the tools read it. */
export interface ToolExecAgent {
  readonly id?: string
  readonly session?: ToolExecSession
}

/** The tool execution context fields the plugin consumes. */
export interface ToolExecContext {
  readonly agent?: ToolExecAgent
  readonly signal?: AbortSignal
}

/** Arguments arrive as decoded JSON; every field is narrowed on read. */
export type ToolArgs = Readonly<Record<string, unknown>>

/** One persisted ownership record. */
export interface OwnerRecord {
  readonly ownerSessionId: string
  readonly createdAt?: number | string
  readonly [extra: string]: unknown
}

/** The ownership index keyed by the created session id. */
export interface OwnerIndex {
  readonly [sessionId: string]: OwnerRecord
}

/** A resolved model selection. */
export interface ModelSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Raw model-selection arguments from a tool call. */
export interface ModelSelectionArgs {
  readonly provider?: unknown
  readonly model?: unknown
  readonly reasoning_effort?: unknown
}

export interface ModelSelectionSuccess {
  readonly selection: ModelSelection
}

export interface ModelSelectionFailure {
  readonly error: string
}

export type ModelSelectionOutcome = ModelSelectionSuccess | ModelSelectionFailure | null

/**
 * Everything the permission decision of `session_create` is based on.
 *
 * The four facts describe four different reasons to pick a preset; the domain
 * layer turns them into one choice so both tools and tests read the same rule.
 */
export interface PermissionRequest {
  /** The `permission_preset` argument; `''` when the caller did not pass one. */
  readonly explicitPreset: string
  /** Whether `permission.inherit` is on. */
  readonly inherit: boolean
  /** Configured `permission.defaultPreset`; `''` when the config names none. */
  readonly defaultPreset: string
  /** The creating session's current preset; `''` when it cannot be read. */
  readonly creatorPreset: string
}

/** The resolved permission decision: which preset, and why. */
export interface PermissionResolution {
  readonly source: PermissionSource
  /** The preset to apply; `''` means "leave the host default alone". */
  readonly preset: string
}

/**
 * One permission change as the result renderers report it.
 *
 * `applied` separates "nothing needed doing" from "tried and failed": a failed
 * create/session still succeeded, so the reason has to survive in the text.
 */
export interface PermissionOutcome {
  readonly source: PermissionSource
  /** The preset that was (or should have been) applied; `''` when none. */
  readonly preset: string
  readonly applied: boolean
  /** Why the preset was not applied; only present when `applied` is false. */
  readonly error?: string
}

/** Result of running the host `/permission` command for one preset. */
export interface PermissionApplyResult {
  readonly ok: boolean
  readonly message: string
}

/** Options of `deliver`/`wake`. */
export interface DeliveryOptions {
  readonly sessionId: string
  readonly text: string
  readonly senderId?: string
  /** Whether the body carries the `Agent <id> sent a message:` prefix. */
  readonly attribution?: boolean
  /** How a running target is woken; idle targets always get a follow-up. */
  readonly whenRunning?: WhenRunningPolicy
  /** Cancels the wait for the target agent; the host work keeps its owner. */
  readonly signal?: AbortSignal
}

/** Result of a delivery attempt; failures are text, never exceptions. */
export interface DeliveryResult {
  readonly ok: boolean
  readonly text: string
}

/**
 * Options of `waitForIdle`.
 *
 * A wait is worth having even without the reply — the status alone says what
 * happened — so reading the log is optional: with `readReply: false` the wait
 * still happens, but the session log is not read at all.
 */
export interface WaitForIdleOptions {
  /** Whether the idle session's latest assistant reply is read; defaults to `true`. */
  readonly readReply?: boolean
  /** Cancels the wait and its reply read; the host work keeps its owner. */
  readonly signal?: AbortSignal
}

/** Result of `waitForIdle`. */
export interface WaitResult {
  readonly status: WaitOutcome
  readonly reply: string
}

/** A `text` content block of a host message, sent or received. */
export interface AgentTextBlock {
  readonly type: 'text'
  readonly text: string
}

/**
 * The relay source of a cross-session message.
 *
 * `form: 'relay'` is the host wire literal; keeping it a literal type documents
 * the protocol without inventing a domain enum.
 */
export interface AgentMessageSource {
  readonly kind: MessageKind.AgentMessage
  readonly form: 'relay'
  readonly senderSessionId?: string
}

/** A hand-built host user message attributed to the sending session. */
export interface AgentMessage {
  readonly id: string
  readonly role: 'user'
  readonly content: readonly AgentTextBlock[]
  readonly source: AgentMessageSource
}

/** A session event as the read paths consume it. */
export interface SessionEventView {
  readonly type?: string
  readonly data?: SessionEventData
}

export interface SessionEventData {
  readonly content?: unknown
  readonly source?: SessionEventSource
  /** The assistant message wrapper: `assistant/message` stores its content here. */
  readonly message?: SessionEventMessage
}

export interface SessionEventMessage {
  readonly content?: unknown
}

export interface SessionEventSource {
  readonly kind?: unknown
}

/** One row of `session_list`. */
export interface SessionView {
  readonly id: string
  readonly title: string
  readonly workspace: string
  readonly cwd: string
  readonly status: SessionStatus
  readonly model: string
  /** The session's permission preset; `''` when the host reports none. */
  readonly permission: string
  readonly owner: string
  readonly updatedAt: unknown
}

/** One recent message rendered by `session_get`. */
export interface SessionMessageView {
  readonly type: SessionEventKind
  readonly kind: string
  readonly text: string
  /** Names of the message's `tool-call` blocks, in order; empty when it has none. */
  readonly toolCalls: readonly string[]
  /** Whether the message carries a `reasoning` block. */
  readonly hasReasoning: boolean
}

/** Everything `session_get` renders. */
export interface SessionDetail {
  readonly id: string
  readonly createdAt: unknown
  readonly cwd: unknown
  readonly parentSession: unknown
  readonly origin: unknown
  readonly agentPreset: unknown
  readonly status: SessionStatus
  /** `provider/model` of the session's recorded choice; `''` when it has none. */
  readonly model: string
  /** The session's permission preset; `''` when the host reports none. */
  readonly permission: string
  readonly owner: string
  readonly recentMessages: readonly SessionMessageView[]
}

/** Input of the list renderer. */
export interface SessionListView {
  readonly rows: readonly SessionView[]
  /** Number of sessions matching the filters, before pagination. */
  readonly total: number
  /** Number of matching rows skipped before `rows`. */
  readonly offset: number
}

/** One deduplicated session hit of `session_search`. */
export interface SearchHit {
  readonly sessionId: string
  readonly title: string
  readonly snippet: string
}

/**
 * Result of `session_search`, and the input of its renderer.
 *
 * `total` counts the raw hits returned by the host, before hits are collapsed
 * per session; `hits` holds one row per matching session.
 */
export interface SearchView {
  readonly hits: readonly SearchHit[]
  readonly total: number
  readonly hasMore: boolean
}

/**
 * One workspace, as every layer passes it around.
 *
 * The registry reports each field as `unknown`, so this is the read-only
 * projection a caller narrows field by field; the host's registry entities
 * satisfy it. It lives here because it is a data model rather than a host
 * method surface: `shared` may not import `host`, and the attribution model
 * below needs the type. `host/contracts.ts` re-exports it, so the host-facing
 * spelling is unchanged.
 */
export interface WorkspaceSummary {
  readonly id?: unknown
  readonly title?: unknown
  readonly path?: unknown
  readonly sessionIds?: unknown
  /** ISO-8601 creation instant the registry reports; absent on a partial record. */
  readonly createdAt?: unknown
  /** ISO-8601 last-mutation instant the registry reports; absent on a partial record. */
  readonly updatedAt?: unknown
}

/**
 * A session's workspace plus how that answer was obtained.
 *
 * `workspace` alone cannot say whether the session is *registered* in it, and
 * the difference is user-visible: a session moved out of a group is still
 * covered by that group's path, so an unmarked name would claim a membership
 * that no longer exists. `attribution` keeps the two answers apart instead of
 * collapsing them into one name.
 */
export interface WorkspaceResolution {
  /** The owning workspace, or `null` when no workspace claims this session. */
  readonly workspace: WorkspaceSummary | null
  /** How `workspace` was determined. */
  readonly attribution: WorkspaceAttribution
}

/**
 * The workspaces a `session_list` workspace argument matched.
 *
 * Only the matched workspaces are kept: a session belongs to a workspace by
 * membership or path inference alone, so there is no raw argument left to
 * compare against once nothing registered matches.
 */
export interface WorkspaceFilter {
  readonly matched: readonly WorkspaceMatch[]
}

/** A workspace as far as the filter needs to identify it. */
export interface WorkspaceMatch {
  readonly id?: unknown
  readonly title?: unknown
  readonly path?: unknown
}

/**
 * The outcome of one change requested from `session_create` / `session_update`.
 *
 * Three named states instead of one "maybe value / maybe error" object: the
 * renderer decides per state, so "not requested" can never be mistaken for
 * "applied" or for "failed". `T` keeps the applied value structured — the
 * change pipeline reports *what* the host accepted, the format layer decides
 * how to display it.
 */
export type ChangeView<T> =
  | { readonly kind: ChangeKind.Applied; readonly value: T }
  | { readonly kind: ChangeKind.Failed; readonly error: string }
  | { readonly kind: ChangeKind.Skipped }

/**
 * A performed (or unnecessary) workspace-membership change of `session_update`.
 *
 * `left` is what makes the result readable: a session that moved between groups
 * otherwise looks like one that was already there, because both name the same
 * destination.
 */
export interface WorkspaceChangeSuccess {
  /** What the request did: attach, detach, or leave the groups unchanged. */
  readonly kind: WorkspaceMoveKind
  /** Name of the workspace the session belongs to now; `''` when it left every group. */
  readonly workspace: string
  /** Names of the workspaces the session left, in registry order. */
  readonly left: readonly string[]
}

/** A workspace-membership request the plugin refused or the host rejected. */
export interface WorkspaceChangeFailure {
  readonly error: string
}

export type WorkspaceChangeView = WorkspaceChangeSuccess | WorkspaceChangeFailure

/** Input of the `session_create` renderer. */
export interface CreatedSessionView {
  readonly sessionId: string
  readonly workspace: string
  readonly cwd: string
  readonly agentPreset: string
  readonly owner: string
  readonly title: ChangeView<string>
  readonly model: ChangeView<ModelSelection>
  /** `undefined` when nothing decided the preset (`PermissionSource.Unspecified`). */
  readonly permission: PermissionOutcome | undefined
  readonly started: string
}

/** Input of the `session_update` renderer. */
export interface UpdatedSessionView {
  readonly sessionId: string
  readonly title: ChangeView<string>
  readonly model: ChangeView<ModelSelection>
  /** `undefined` when the caller did not ask for a permission change. */
  readonly permission: PermissionOutcome | undefined
  /** Absent when the caller did not ask for a workspace change. */
  readonly workspace?: WorkspaceChangeView
}

/** Successful authorization of a send/wake target. */
export interface AuthorizedTarget {
  readonly sessionId: string
  readonly callerId: string
}

/** Rejected send/wake target, already rendered as outward text. */
export interface AuthorizationFailure {
  readonly error: string
}

export type AuthorizationResult = AuthorizedTarget | AuthorizationFailure
