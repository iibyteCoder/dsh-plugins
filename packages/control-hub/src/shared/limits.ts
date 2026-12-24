/**
 * Every numeric bound and default used by the plugin.
 *
 * Keeping the numbers here means pagination, truncation and timeout rules are
 * stated once and cannot drift between a schema description, a clamp and a
 * renderer: `config/schema.ts` derives its `min`/`max`/`default` values from
 * these constants, and the tool layer clamps against the same ones.
 */

/** Default number of `session_list` rows. */
export const DEFAULT_LIST_LIMIT = 30

/** Smallest accepted `session_list` limit. */
export const MIN_LIST_LIMIT = 1

/** Largest accepted `session_list` limit. */
export const MAX_LIST_LIMIT = 200

/** Default number of `session_list` rows to skip. */
export const DEFAULT_LIST_OFFSET = 0

/** Smallest accepted `session_list` offset. */
export const MIN_LIST_OFFSET = 0

/** Default number of `session_get` recent messages. */
export const DEFAULT_RECENT_MESSAGES = 10

/** Smallest accepted `session_get.include_recent`. */
export const MIN_RECENT_MESSAGES = 0

/** Largest accepted `session_get.include_recent`. */
export const MAX_RECENT_MESSAGES = 50

/** Longest single recent-message excerpt rendered by `session_get`. */
export const MAX_RECENT_MESSAGE_CHARS = 500

/**
 * Default number of assistant reply characters kept by `session_wait`.
 *
 * It is also the default of the configurable cap `session_wait.replyMaxChars`,
 * so an unconfigured tool truncates exactly like the renderer's own default.
 */
export const MAX_REPLY_CHARS = 2000

/** Smallest accepted `session_wait.replyMaxChars`. */
export const MIN_REPLY_MAX_CHARS = 1

/** Largest accepted `session_wait.replyMaxChars`. */
export const MAX_REPLY_MAX_CHARS = 10000

/** Wait budget used when `timeout_ms` is missing or invalid. */
export const DEFAULT_TIMEOUT_MS = 120000

/** Smallest accepted wait budget. */
export const MIN_TIMEOUT_MS = 1000

/** Largest accepted wait budget. */
export const MAX_TIMEOUT_MS = 600000

/**
 * Cooperative host timeout declared by `session_send` and `session_wake`.
 *
 * Both tools wait on the host's `resolveAgent`, which may resume a cold
 * session before the message is enqueued. The host aborts `exec.signal` at
 * this budget and maps the call to `TOOL_TIMEOUT` when that wait never ends.
 */
export const MESSAGING_TOOL_TIMEOUT_MS = 60000

/**
 * Time `session_wait` is given beyond its own longest possible wait window.
 *
 * The host deadline must never preempt the tool's own `timeout_ms`, so the
 * budget is anchored to {@link MAX_TIMEOUT_MS} rather than to the live
 * `timeoutMaxMs` config, and adds this margin for the authorization, session
 * lookup and reply reads around the wait.
 */
export const WAIT_TOOL_TIMEOUT_MARGIN_MS = 30000

/** Cooperative host timeout declared by `session_wait`. */
export const WAIT_TOOL_TIMEOUT_MS = MAX_TIMEOUT_MS + WAIT_TOOL_TIMEOUT_MARGIN_MS

/** Default number of `session_search` hits. */
export const SEARCH_DEFAULT_LIMIT = 20

/** Smallest accepted `session_search` limit. */
export const SEARCH_MIN_LIMIT = 1

/** Largest accepted `session_search` limit. */
export const SEARCH_MAX_LIMIT = 50

/** Longest single hit snippet rendered by `session_search`. */
export const SEARCH_SNIPPET_CHARS = 200

/**
 * How many archived session ids `workspace_archive_sessions` lists explicitly.
 *
 * The result still reports the total; only the enumeration is bounded, so a
 * workspace with hundreds of sessions does not flood the tool result.
 */
export const MAX_ARCHIVE_LISTED_SESSIONS = 10

/**
 * How deep a host error's `cause` chain is followed.
 *
 * The workspace controller throws `RemoteError` values directly, but a wrapper
 * (or a profile-aware client) may nest one behind its own error, so the
 * diagnostic is looked up through the chain — boundedly, so a self-referential
 * `cause` cannot loop.
 */
export const MAX_HOST_ERROR_CAUSE_DEPTH = 4
