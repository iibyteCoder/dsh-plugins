/**
 * Closed vocabularies used across the plugin.
 *
 * Every domain concept that has a finite, stable set of values is spelled once
 * here, so a tool, a renderer, a schema and a test can only ever compare
 * against the same spelling.
 *
 * Two declaration forms are used, and the difference is deliberate:
 *
 * - `enum`s describe values the plugin *reports* (`ToolName`, `SessionStatus`,
 *   `ErrorCode`, …). Nobody outside this module needs the underlying literal;
 *   the nominal type keeps the vocabulary closed at every call site.
 * - enum *objects* (`as const` plus a same-named union type) describe the
 *   plugin's *configuration vocabulary* — the strings a profile writes in
 *   `cordis.patch.yml`. Those values are compared against, initialized from
 *   and used as literal object keys by the tool, domain and host layers
 *   (`confirm === 'never'`, `whenRunning = 'steer'`, `Record<scope, string>`
 *   tables). A TypeScript string enum is nominal in the assignment direction:
 *   an enum-typed field accepts no plain literal, so every one of those call
 *   sites would need a cast. The enum object keeps the vocabulary closed and
 *   single-sourced while its members stay ordinary string literals.
 */

/** The public tool names registered with the host. */
export enum ToolName {
  SessionList = 'session_list',
  SessionGet = 'session_get',
  SessionCreate = 'session_create',
  SessionUpdate = 'session_update',
  SessionClose = 'session_close',
  SessionOpen = 'session_open',
  SessionSend = 'session_send',
  SessionWake = 'session_wake',
  SessionWait = 'session_wait',
  SessionSearch = 'session_search',
  /** List the workspaces in sidebar order, with their session counts. */
  WorkspaceList = 'workspace_list',
  /** Register an existing directory as a workspace. */
  WorkspaceCreate = 'workspace_create',
  /** Change one workspace's title. */
  WorkspaceRename = 'workspace_rename',
  /** Move one workspace within the sidebar order. */
  WorkspaceMove = 'workspace_move',
  /** Delete one workspace registration, keeping its directory and sessions. */
  WorkspaceDelete = 'workspace_delete',
  /** Move one session within its workspace's session order. */
  WorkspaceMoveSession = 'workspace_move_session',
  /** Pin one session ahead of the unpinned ones. */
  WorkspacePinSession = 'workspace_pin_session',
  /** Remove one session's pin. */
  WorkspaceUnpinSession = 'workspace_unpin_session',
  /** Archive every unarchived session of one workspace. */
  WorkspaceArchiveSessions = 'workspace_archive_sessions',
}

/**
 * Every tool name, in the order the plugin documents and resolves them.
 *
 * The config schema derives its per-tool keys from this list and the resolver
 * derives its per-tool policy table from it, so a tool cannot be resolvable
 * without also being configurable; `Object.values(ToolName)` keeps both in step
 * with the enum itself instead of restating the spellings a third time.
 */
export const TOOL_NAMES: readonly ToolName[] = Object.values(ToolName)

/**
 * Stable error codes rendered as `control-hub: <CODE>: <detail>`.
 *
 * Only failures that already carried a machine-readable code before the
 * TypeScript migration are listed; plain validation messages keep their
 * original text and are rendered through `controlHubText`.
 */
export enum ErrorCode {
  ConfirmRequired = 'CONFIRM_REQUIRED',
  TargetNotAllowed = 'TARGET_NOT_ALLOWED',
  ScopeDenied = 'SCOPE_DENIED',
  SelfCloseForbidden = 'SELF_CLOSE_FORBIDDEN',
  SelfTarget = 'SELF_TARGET',
  SessionArchived = 'SESSION_ARCHIVED',
  SessionNotFound = 'SESSION_NOT_FOUND',
  GetFailed = 'GET_FAILED',
  WaitTimeout = 'WAIT_TIMEOUT',
  SearchUnavailable = 'SEARCH_UNAVAILABLE',
  SearchFailed = 'SEARCH_FAILED',
}

/** Lifecycle status of one session, as control-hub reports it. */
export enum SessionStatus {
  Running = 'running',
  Idle = 'idle',
  Blank = 'blank',
  Archived = 'archived',
  Unknown = 'unknown',
}

/**
 * Values accepted by the `session_list` status filter (`all` means no filter).
 *
 * This vocabulary is both reported and configured: the tool advertises exactly
 * these five values, and the same five are the accepted spellings of
 * `session_list.status` in the profile config. It is an enum object rather
 * than an `enum` because that configured default is compared against, and
 * initialized from, plain literals in the tool layer.
 */
export const StatusFilter = {
  /** No status filtering: every visible session is listed. */
  All: 'all',
  /** The session has a turn in flight. */
  Running: 'running',
  /** The session is idle and can be woken. */
  Idle: 'idle',
  /** The session was created but has never run a turn. */
  Blank: 'blank',
  /** The session is archived and is not started by a message. */
  Archived: 'archived',
} as const

export type StatusFilter = (typeof StatusFilter)[keyof typeof StatusFilter]

/**
 * What happened to one requested change of a create/update call.
 *
 * `Skipped` is a state of its own: a change the caller did not ask for must not
 * look like one that was applied, and it must not look like a failure either.
 */
export enum ChangeKind {
  /** The host accepted the change. */
  Applied = 'applied',
  /** The change was requested and failed; the session itself is unaffected. */
  Failed = 'failed',
  /** The caller did not request this change. */
  Skipped = 'skipped',
}

/**
 * The three possible effects of a `session_update.workspace` argument.
 *
 * `Attach` and `Detach` are host mutations; `Noop` is the idempotent answer to
 * a request that the current membership already satisfies. The vocabulary sits
 * with the other closed sets because `shared/types.ts` reports it in a result
 * view, and `shared` may not reach into `domain`.
 */
export enum WorkspaceMoveKind {
  Attach = 'attach',
  Detach = 'detach',
  Noop = 'noop',
}

/**
 * How the workspace reported for a session was determined.
 *
 * The host exposes no explicit session→workspace field, so ownership is derived
 * from two signals of different strength (see `workspaceForSession`). Naming the
 * signal is what lets a listing reader tell an explicit membership from a path
 * coincidence: after `session_update` moves a session out of its group, the
 * containing-path rule still names that group, and only the attribution says so.
 */
export enum WorkspaceAttribution {
  /** The workspace's own `sessionIds` list registers this session. */
  Registered = 'registered',
  /** No registration; the name came from the deepest workspace containing the cwd. */
  Inferred = 'inferred',
  /** Neither registration nor a containing workspace applies. */
  None = 'none',
}

/**
 * Why a `workspace` argument did not resolve to exactly one workspace.
 *
 * The three failures are different answers, not one: an empty needle is a
 * parameter error, an unknown one is a miss the caller may have spelled wrong,
 * and an ambiguous one names several real workspaces and must show them. The
 * selector reports which happened instead of collapsing all three into "no
 * match", because only the ambiguous case can be resolved by looking at the
 * candidates.
 */
export enum WorkspaceSelectorFailure {
  /** The argument was empty after trimming: nothing to match. */
  EmptyNeedle = 'empty',
  /** No workspace matches the argument by id, path or title. */
  NotFound = 'not-found',
  /** Several workspaces share the requested title; the caller must pick by id. */
  Ambiguous = 'ambiguous',
}

/**
 * The stable error codes the workspace controller and registry can report.
 *
 * These are the `code` values of the host `RemoteError`s the workspace tools
 * translate into text (contract §4 S2), so the tool layer compares against these
 * members instead of repeating the wire spellings. An enum object rather than an
 * `enum` because each member is compared against a plain string read off the
 * host error, for the reason stated at the top of this file.
 *
 * Declared here rather than per tool because several tools map the same code:
 * `workspace_delete`, `workspace_rename` and `workspace_archive_sessions` all
 * have to tell a not-found apart from a name conflict.
 */
export const WorkspaceHostErrorCode = {
  /** The directory is not an existing absolute path the host can register. */
  InvalidPath: 'workspace/invalid-path',
  /** Another workspace already carries that title. */
  NameConflict: 'workspace/name-conflict',
  /** No workspace carries that identity (the argument named a stale id). */
  NotFound: 'workspace/not-found',
  /** One or more of the workspace's sessions has running work; nothing was written. */
  SessionsActive: 'workspace/sessions-active',
  /** The requested reorder anchor is not a valid position (e.g. a workspace moved before itself). */
  MoveInvalid: 'workspace/move-invalid',
  /** The request itself was malformed (blank title, bad shape). */
  BadRequest: 'gateway/bad-request',
} as const

export type WorkspaceHostErrorCode =
  (typeof WorkspaceHostErrorCode)[keyof typeof WorkspaceHostErrorCode]

/** Outcome of `session_wait`, distinguishing the five terminal states. */
export enum WaitOutcome {
  Archived = 'archived',
  Cold = 'cold',
  Timeout = 'timeout',
  Idle = 'idle',
  /** No such session: neither the listing nor the session store knows the id. */
  NotFound = 'not-found',
}

/**
 * Where a newly created session's permission preset came from.
 *
 * The four values are the four answers to "why does the new session have this
 * preset?", so the create result can explain the choice instead of only naming
 * it. `Unspecified` means the plugin did not touch the preset at all.
 */
export enum PermissionSource {
  /** The `permission_preset` tool argument named the preset. */
  Explicit = 'explicit',
  /** Copied from the session that created the new one. */
  Inherited = 'inherited',
  /** Taken from the configured `permission.defaultPreset`. */
  Default = 'default',
  /** Nothing applies; the host's own default stays in charge. */
  Unspecified = 'unspecified',
}

/** The `source.kind` carried by a relayed agent message. */
export enum MessageKind {
  AgentMessage = 'agent-message',
}

/**
 * How a woken session receives a message.
 *
 * `Queue` keeps the host's wire/display verb `followup`: the message is
 * queued and starts a turn on an idle target.
 */
export enum DeliveryMode {
  Queue = 'followup',
  Steer = 'steer',
}

/** Host event types that carry a conversation message. */
export enum SessionEventKind {
  UserMessage = 'user/message',
  AssistantMessage = 'assistant/message',
}

/** Host services read through `ctx.get`. */
export enum HostService {
  SessionController = 'sessionController',
  WorkspaceController = 'workspaceController',
  WorkspaceRegistry = 'workspaceRegistry',
  Sessions = 'sessions',
  Agents = 'agents',
  SessionQuery = 'sessionQuery',
  Commands = 'commands',
  PermissionPresets = 'permissionPresets',
  /**
   * Owner of the routable model catalog (`models/catalog`).
   *
   * DSH 0.3 moved it off {@link HostService.SessionController}; a profile whose
   * host has no LLM registry does not provide it.
   */
  ModelController = 'modelController',
}

/** The `owner` filter sentinel values of `session_list`; any other value is a session id. */
export enum OwnerFilter {
  Any = 'any',
  Self = 'self',
}

// ---------------------------------------------------------------------------
// Config vocabularies (`config/schema.ts`).
//
// Each set below is what a profile may write for one tool-policy field. They
// are enum objects for the reason stated at the top of this file: the resolved
// value is used as a plain string by every consumer, so the members have to
// stay string literals.
// ---------------------------------------------------------------------------

/** How much of the session graph a read tool may see (`session_list`/`session_get`/`session_search`). */
export const PermissionScope = {
  /** Every session is readable; the allow/deny filters still apply. */
  All: 'all',
  /** Only sessions whose cwd lives inside the caller's workspace. */
  Workspace: 'workspace',
  /** Only sessions the calling session created (including its subagents). */
  Owned: 'owned',
} as const

export type PermissionScope = (typeof PermissionScope)[keyof typeof PermissionScope]

/** Which sessions a mutating tool may act on (`session_update`/`_close`/`_open`/`_send`/`_wake`). */
export const PermissionTargets = {
  /** Only sessions the caller created. */
  Owned: 'owned',
  /** Any session, subject to the confirmation policy. */
  Any: 'any',
} as const

export type PermissionTargets = (typeof PermissionTargets)[keyof typeof PermissionTargets]

/** When a mutating tool demands `confirm: true` before it acts. */
export const ConfirmPolicy = {
  /** Never ask; the scope and target rules alone decide. */
  Never: 'never',
  /** Ask only for a session the caller did not create. */
  NonOwned: 'non-owned',
  /** Always ask, including for the caller's own sessions. */
  Always: 'always',
} as const

export type ConfirmPolicy = (typeof ConfirmPolicy)[keyof typeof ConfirmPolicy]

/**
 * How `session_wake` treats a target that is already running.
 *
 * The second value is the config spelling `queue`; delivery itself reports it
 * with the host's own verb `followup` ({@link DeliveryMode.Queue}), so the
 * translation from "queue the message" to "the host's follow-up turn" happens
 * once, where the message is delivered.
 */
export const WakeDelivery = {
  /** Steer the running turn at its next step boundary. */
  Steer: 'steer',
  /** Queue the message as a follow-up turn instead of interrupting. */
  Queue: 'queue',
} as const

export type WakeDelivery = (typeof WakeDelivery)[keyof typeof WakeDelivery]

/** Whether `session_create` requires an initial task. */
export const CreateTaskPolicy = {
  /** `message` is required: the new session is started immediately. */
  Required: 'required',
  /** `message` is optional: without it the new session is created but not started. */
  Optional: 'optional',
} as const

export type CreateTaskPolicy = (typeof CreateTaskPolicy)[keyof typeof CreateTaskPolicy]

/** Where `session_create` may put a new session. */
export const CreateWorkspacePolicy = {
  /** Any workspace, explicit cwd, or the caller's cwd. */
  Any: 'any',
  /** Only the caller's own cwd. */
  Same: 'same',
  /** Only a target inside a workspace named by `filters.allowWorkspaces`. */
  Allowlist: 'allowlist',
} as const

export type CreateWorkspacePolicy = (typeof CreateWorkspacePolicy)[keyof typeof CreateWorkspacePolicy]
