/**
 * The host method surface control-hub actually calls.
 *
 * Every interface is a deliberate subset: a plugin must not depend on host
 * internals it never uses. All imports are type-only, so the compiled plugin
 * never loads a second copy of a host package.
 */
import type { AgentStatus } from '@deepseek-ai/dsh-agent'
import type { AgentMessage, WorkspaceSummary } from '../shared/types.js'

/**
 * The one list request this plugin issues.
 *
 * The host's request carries a persistence cursor and nothing else; the plugin
 * always asks for the first page, so it sends an empty request. There is no
 * free-text `search` clause on this call — content search is
 * `sessionQuery.searchSessions`.
 */
export interface SessionListRequest {
  readonly cursor?: string
}

/** One recorded model choice: the host stores provider and model together. */
export interface ModelSelectionRecord {
  readonly provider?: unknown
  readonly model?: unknown
  readonly reasoningEffort?: unknown
}

/**
 * The wire view of the host's `modelSelection` projection.
 *
 * `lastUsed` is the choice of the latest recorded model request; `next` is the
 * choice the next request will use — the host folds a recorded-but-unused
 * selection into `next` and falls back to `lastUsed` when there is none, so an
 * idle session still names its model here. Both are `null` until a model is
 * selected, so neither field may be assumed to exist.
 */
export interface SessionModelProjection {
  readonly lastUsed?: ModelSelectionRecord | null
  readonly next?: ModelSelectionRecord | null
}

/**
 * The host's `permissions` projection wire view.
 *
 * The projection folds the sandbox mode and the approval policy into one preset
 * name; only that name crosses the wire, so `currentValue` is the whole state a
 * reader can see.
 */
export interface SessionPermissionProjection {
  readonly currentValue?: unknown
}

export interface SessionProjectionValues {
  readonly title?: unknown
  readonly modelSelection?: SessionModelProjection
  readonly permissions?: SessionPermissionProjection
  readonly updatedAt?: unknown
}

export interface SessionProjections {
  readonly values?: SessionProjectionValues
}

export interface SessionSummaryMeta {
  readonly cwd?: unknown
}

/** The identity fields a listing row or session header may carry. */
export interface SessionIdentity {
  readonly sessionId?: unknown
  readonly id?: unknown
}

/**
 * One row of the host session listing.
 *
 * `parentSessionId` is the field name the host's listing projection uses for
 * the session that created this one; some rows carry it as `parentSession`
 * instead, so every reader has to fall back from the first to the second.
 */
export interface SessionSummary extends SessionIdentity {
  readonly sessionId?: unknown
  readonly id?: unknown
  readonly parentSessionId?: unknown
  readonly parentSession?: unknown
  readonly cwd?: unknown
  readonly title?: unknown
  readonly running?: unknown
  readonly blank?: unknown
  readonly status?: unknown
  readonly updatedAt?: unknown
  readonly createdAt?: unknown
  readonly meta?: SessionSummaryMeta
  readonly projections?: SessionProjections
}

export interface SessionListValue {
  readonly items?: unknown
}

export interface SessionCreateRequest {
  workspaceId?: string
  cwd?: string
  agentPreset?: string
}

export interface SessionCreateValue {
  readonly sessionId?: unknown
  readonly agentPreset?: unknown
}

export interface SessionRenameRequest {
  readonly sessionId: string
  readonly title: string
}

export interface SessionSelectModelRequest {
  readonly sessionId: string
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** One model offered by a provider group of the model catalog. */
export interface ModelCatalogModel {
  readonly id?: unknown
}

/**
 * One provider and the models it currently offers.
 *
 * `id` is the provider id; the host also sends the provider's display `name`,
 * which no reader of this plugin needs.
 */
export interface ModelCatalogGroup {
  readonly id?: unknown
  readonly models?: readonly ModelCatalogModel[]
}

/**
 * The payload of `modelController.catalog()`.
 *
 * The host's own `ModelCatalog` also carries `default`, `routableProviders` and
 * `failures`; control-hub reads only the provider-grouped models, so only
 * `groups` is declared and the other fields are ignored instead of mirrored.
 */
export interface ModelCatalogValue {
  readonly groups?: readonly ModelCatalogGroup[]
}

/**
 * The host service that owns the routable model catalog.
 *
 * DSH 0.3 moved the catalog off `sessionController` onto this service, whose
 * Remote namespace is `models` and whose endpoint is `models/catalog`. It is
 * mounted only while the host's LLM registry and Agent default-model service
 * exist, so a profile without them does not provide it.
 */
export interface ModelController {
  /** Every currently routable model, grouped by provider. */
  catalog(): Promise<Readonly<ModelCatalogValue>>
}

/**
 * The live agent capabilities used by the messaging layer.
 *
 * The host's public `Agent` declares these verbs in terms of its own message
 * type; control-hub builds the message by hand (no host runtime import), so
 * the subset is restated here with the plugin's message shape.
 *
 * `inject`, `followup` and `steer` are synchronous: the host enqueues the
 * message and returns `void`, so a delivery failure is a throw, never a
 * rejected promise. `whenIdle` is the one asynchronous verb.
 */
export interface TargetAgent {
  readonly status?: AgentStatus
  inject(message: AgentMessage): void
  followup(message: AgentMessage): void
  steer(message: AgentMessage): void
  whenIdle?(): Promise<unknown>
}

export interface AgentResolutionError {
  readonly code?: unknown
  readonly message?: unknown
}

export interface AgentResolution {
  readonly agent?: TargetAgent
  readonly error?: AgentResolutionError | null
}

export interface SessionController {
  /**
   * The host's listing call takes the request and, as a second positional
   * argument, the signal that cancels its persistence reads. The signal is
   * declared required in the host types and only tolerated as `undefined` by
   * the current implementation, so every call site passes the slot explicitly
   * instead of relying on that tolerance.
   */
  list(
    request: SessionListRequest,
    signal: AbortSignal | undefined,
  ): Promise<SessionListValue | undefined>
  create(request: SessionCreateRequest): Promise<SessionCreateValue | undefined>
  rename(request: SessionRenameRequest): Promise<unknown>
  selectModel(request: SessionSelectModelRequest): Promise<unknown>
  resolveAgent(sessionId: string): Promise<AgentResolution | undefined>
}

/**
 * One workspace, as the read-only projection every layer sees.
 *
 * Declared in `shared/types.ts`: the attribution model there needs the shape,
 * and a `shared` module may not import this one. Re-exported here because this
 * file is the host-facing contract surface the rest of the plugin imports, so
 * no call site has to know where the projection is declared.
 */
export type { WorkspaceSummary }

/**
 * A workspace the host can attach a session to: its id is a non-empty string.
 *
 * The registry reports `id` as `unknown`, and the host registers a new session
 * in `workspace.sessionIds` only when the create request names a workspace id,
 * so a workspace without one cannot receive a session. Creating a session in a
 * workspace therefore requires this narrowing first.
 */
export interface IdentifiedWorkspace extends WorkspaceSummary {
  readonly id: string
}

/**
 * One durable workspace, plus the two verbs that own its session list.
 *
 * The host registry's `list()` returns these entities themselves; the read-only
 * {@link WorkspaceSummary} projection is the same record, so an entity also
 * satisfies a summary. Only a membership change needs the methods, and the host
 * validates the session's stored cwd against the workspace path inside
 * `attachSession`: a session can join a workspace only when both are equal.
 */
export interface WorkspaceEntityContract extends WorkspaceSummary {
  attachSession(sessionId: string): Promise<void>
  detachSession(sessionId: string): Promise<void>
}

/**
 * The host workspace registry.
 *
 * `list()` is synchronous: it projects the in-memory entity cache in durable
 * registry order and performs no persistence reads, so no caller may treat the
 * result as a promise. The entries are entities, which also serve as the
 * read-only {@link WorkspaceSummary} a read tool works on. `archivedSessionIds`
 * and `pinnedSessionIds` are getters of the same registry: the first lists the
 * archived sessions, the second the pinned ones, most recently pinned first.
 */
export interface WorkspaceRegistry {
  list(): readonly WorkspaceEntityContract[]
  readonly archivedSessionIds?: readonly unknown[]
  readonly pinnedSessionIds?: readonly unknown[]
}

/**
 * One workspace as the workspace controller reports it.
 *
 * The identity field is `workspaceId`, not `id`: the controller and the registry
 * spell the same identity differently (the registry entity carries `id`), and
 * passing one where the other is expected silently targets nothing. Every write
 * request therefore takes `workspaceId`, and only this projection is returned by
 * the mutations.
 */
export interface WorkspaceView {
  readonly workspaceId: string
  /** Canonical host directory path. */
  readonly path: string
  /** User-visible title. */
  readonly title: string
  /** Sessions accounted to this workspace, in manual order. */
  readonly sessionIds: readonly string[]
  /** ISO-8601 creation instant. */
  readonly createdAt: string
  /** ISO-8601 last-mutation instant. */
  readonly updatedAt: string
}

/** Registration request: an existing directory, which the host canonicalizes. */
export interface WorkspaceCreateRequest {
  readonly path: string
}

/**
 * Result of `workspaceController.create`.
 *
 * `created: false` means the canonical path was already registered; the host is
 * idempotent on that path and returns the existing workspace instead of failing,
 * so a caller has to say "already registered" rather than "created".
 */
export interface WorkspaceCreateResult {
  readonly workspace: WorkspaceView
  readonly created: boolean
}

/** Result of a workspace mutation that returns the complete changed row. */
export interface WorkspaceValue {
  readonly workspace: WorkspaceView
}

/** Title mutation request. */
export interface WorkspaceRenameRequest {
  readonly workspaceId: string
  readonly title: string
}

/** Registration deletion request; the directory and the sessions stay. */
export interface WorkspaceDeleteRequest {
  readonly workspaceId: string
}

/** Receipt after one registration was deleted. */
export interface WorkspaceDeleteResult {
  readonly deleted: true
}

/**
 * Order mutation request, insertBefore-style.
 *
 * `beforeWorkspaceId` names the workspace to move ahead of; omitting it moves the
 * workspace to the end. The host rejects a workspace moved before itself as
 * `workspace/move-invalid`.
 */
export interface WorkspaceInsertBeforeRequest {
  readonly workspaceId: string
  readonly beforeWorkspaceId?: string
}

/** Complete workspace registry order after an order mutation. */
export interface WorkspaceOrderResult {
  readonly workspaceIds: readonly string[]
}

/**
 * Session order mutation request within one workspace.
 *
 * `beforeSessionId` names the session to move ahead of; omitting it moves the
 * session to the end. Both sessions must already belong to the workspace.
 */
export interface WorkspaceInsertSessionBeforeRequest {
  readonly workspaceId: string
  readonly sessionId: string
  readonly beforeSessionId?: string
}

/** Request to archive every unarchived session of one workspace. */
export interface WorkspaceArchiveAllRequest {
  readonly workspaceId: string
}

/**
 * Result of archiving a workspace's sessions.
 *
 * `newlyArchivedSessionIds` are the sessions this call archived, in workspace
 * order; it is empty when every member was already archived. The workspace
 * itself is kept.
 */
export interface WorkspaceArchiveAllResult {
  readonly archivedSessionIds: readonly string[]
  readonly newlyArchivedSessionIds: readonly string[]
}

/** Pin request: the session must exist and be unarchived. */
export interface WorkspacePinSessionRequest {
  readonly sessionId: string
}

/** Unpin request: idempotent, a session that is not pinned stays unpinned. */
export interface WorkspaceUnpinSessionRequest {
  readonly sessionId: string
}

/** Complete pinned session set after a mutation, most recently pinned first. */
export interface WorkspacePinResult {
  readonly pinnedSessionIds: readonly string[]
}

export interface ArchiveSessionRequest {
  readonly sessionId: string
  readonly stopActivity: boolean
}

export interface UnarchiveSessionRequest {
  readonly sessionId: string
}

/**
 * The workspace controller: the only write path to workspaces and to their
 * session membership, archive and pin sets.
 *
 * The controller validates every request and reports failures as host
 * `RemoteError`s with the codes named by
 * `shared/enums.ts:WorkspaceHostErrorCode`; control-hub never writes storage
 * directly. `archiveSession`/`unarchiveSession` act on one session, while
 * `archiveAllSessions` acts on a whole workspace and refuses as
 * `workspace/sessions-active` when a member still has running work.
 */
export interface WorkspaceController {
  archiveSession(request: ArchiveSessionRequest): Promise<unknown>
  unarchiveSession(request: UnarchiveSessionRequest): Promise<unknown>
  create(request: WorkspaceCreateRequest): Promise<WorkspaceCreateResult>
  rename(request: WorkspaceRenameRequest): Promise<WorkspaceValue>
  delete(request: WorkspaceDeleteRequest): Promise<WorkspaceDeleteResult>
  insertBefore(request: WorkspaceInsertBeforeRequest): Promise<WorkspaceOrderResult>
  insertSessionBefore(
    request: WorkspaceInsertSessionBeforeRequest,
  ): Promise<WorkspaceValue>
  archiveAllSessions(request: WorkspaceArchiveAllRequest): Promise<WorkspaceArchiveAllResult>
  pinSession(request: WorkspacePinSessionRequest): Promise<WorkspacePinResult>
  unpinSession(request: WorkspaceUnpinSessionRequest): Promise<WorkspacePinResult>
}

/**
 * The live session view: its durable header and event snapshot.
 *
 * `snapshotEvents()` is the host's synchronous event read and is marked
 * `@deprecated` there ("new calls are prohibited"); the live path still uses it
 * and should migrate to `sessionQuery`, which is tracked as follow-up work.
 */
export interface LiveSession {
  readonly header: Record<string, unknown>
  snapshotEvents(): readonly unknown[]
}

export interface SessionRegistry {
  get?(sessionId: string): LiveSession | undefined
}

export interface AgentRegistry {
  get?(sessionId: string): TargetAgent | undefined
}

/**
 * The minimal agent handle a host command executes against.
 *
 * `ctx.commands.execute` reads the agent's session to record the command
 * lifecycle and hands the same object to the command handler, so the plugin
 * only has to pass the host's own agent through — it never builds one.
 */
export interface CommandAgent {
  readonly id?: unknown
}

/**
 * The live agent registry, as far as a permission change needs it.
 *
 * A resident agent is the cheap path; a cold session is resolved through the
 * controller instead.
 */
export interface Agents {
  get?(sessionId: string): CommandAgent | undefined
}

/** The controller's answer for one session id: its agent, or why it failed. */
export interface CommandAgentResolution {
  readonly agent?: CommandAgent
}

/** The single controller method a cold session needs before a command can run. */
export interface SessionAgentResolver {
  resolveAgent(sessionId: string): Promise<CommandAgentResolution | undefined>
}

/** One outcome of a host command handler, as the host normalizes it. */
export interface CommandResult {
  readonly kind: 'success' | 'error'
  readonly text?: string
}

/** One settled command execution: which command ran, and what it decided. */
export interface CommandExecution {
  readonly commandId?: unknown
  readonly result: CommandResult
}

/**
 * The host command registry.
 *
 * `execute` returns `undefined` when the line does not parse or no command of
 * that name is registered, which is how a profile without
 * `@deepseek-ai/dsh-permission-presets` reports the absence of `/permission`.
 */
export interface Commands {
  execute(
    agent: CommandAgent,
    line: string,
    attachments: readonly unknown[],
    signal: AbortSignal,
  ): Promise<CommandExecution | undefined>
}

/** One selectable permission preset, as the host catalog advertises it. */
export interface PermissionPresetEntry {
  readonly value?: unknown
  readonly name?: unknown
  readonly description?: unknown
}

/** The raw payload of `permissionPresets.catalog()`. */
export interface PermissionCatalogValue {
  readonly options?: readonly PermissionPresetEntry[]
  readonly defaultPreset?: unknown
}

/** The permission-preset service, reduced to the one method the plugin reads. */
export interface PermissionPresets {
  catalog(): PermissionCatalogValue
}

/**
 * One ANDed logical-session clause of a cross-session search.
 *
 * The host also accepts `created-at`, `parent` and `availability`; control-hub
 * deliberately only builds `id` and `cwd`, the two clauses its tools expose.
 */
export interface SessionSearchFilter {
  readonly kind: 'id' | 'cwd'
  readonly values: readonly string[]
}

/** Request of `sessionQuery.searchSessions`. */
export interface SessionSearchRequest {
  readonly query: string
  readonly sessionFilters?: readonly SessionSearchFilter[]
  readonly limit?: number
}

/**
 * The header of one search hit.
 *
 * It carries identity, cwd and creation time only — never a title — so a title
 * has to be completed from the session listing.
 */
export interface SessionSearchHeader {
  readonly id?: unknown
  readonly cwd?: unknown
  readonly createdAt?: unknown
}

/** The best event match of one hit; only its snippet is rendered. */
export interface SessionSearchMatch {
  readonly sessionId?: unknown
  readonly snippet?: unknown
}

/** One host search hit: a session plus its best matching event. */
export interface SessionSearchItem {
  readonly header?: SessionSearchHeader
  readonly bestMatch?: SessionSearchMatch
}

/** One page of host search hits. */
export interface SessionSearchResult {
  readonly items?: readonly SessionSearchItem[]
  readonly nextCursor?: unknown
}

/** Execution options accepted by the host search method. */
export interface SessionSearchExec {
  readonly signal?: AbortSignal
}

/** How much projection state one observation computes. */
export type SessionProjectionMode = 'none' | 'all'

/** Options of `sessionQuery.observeSession`. */
export interface SessionObservationOptions {
  readonly signal?: AbortSignal
  readonly projectionMode?: SessionProjectionMode
}

/**
 * One borrowed read cut of a session log.
 *
 * The host pins a cold observation until it is disposed, so a caller copies the
 * header and events and then releases the lease in the same turn.
 */
export interface SessionObservation {
  readonly header: Record<string, unknown>
  readonly events: readonly unknown[]
  readonly [Symbol.dispose]?: () => void
}

/** The host session-query capabilities control-hub calls. */
export interface SessionQueryService {
  searchSessions(
    request: SessionSearchRequest,
    exec?: SessionSearchExec,
  ): Promise<SessionSearchResult | undefined>
  observeSession?(
    sessionId: string,
    options?: SessionObservationOptions,
  ): Promise<SessionObservation>
}
