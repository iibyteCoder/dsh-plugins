/**
 * Which policy fields each tool actually reads.
 *
 * `ToolPolicy` carries eighteen fields, but no tool reads all of them: a read
 * tool has no use for `allowSelf`, a mutating tool never touches `limit`.
 * Showing the whole policy under every tool would put knobs next to a tool
 * that ignores them, so this module records the field set each tool really
 * consumes — the config page shows exactly these and hides the rest.
 *
 * The table mirrors the `policy.<field>` reads in the Host's tool files:
 *
 * | tool | source file | entry point |
 * |---|---|---|
 * | session_list, session_get | `src/tools/read.ts` | `executeSessionList`, `executeSessionGet` |
 * | session_search | `src/tools/search.ts` | `executeSessionSearch` |
 * | session_create | `src/tools/create.ts` | `executeSessionCreate` |
 * | session_update, session_close, session_open | `src/tools/manage.ts` | `executeSessionUpdate`, `executeSessionClose`, `executeSessionOpen` |
 * | session_send, session_wake, session_wait | `src/tools/send.ts` | `executeSessionSend`, `executeSessionWake`, `executeSessionWait` |
 *
 * Every tool also reads `enabled` — not in its own file but in
 * `src/tools/registry.ts`, which drops a disabled tool from the registration
 * surface; that field is listed first for every tool.
 *
 * Three reads need care because they sit behind a shared helper, and getting
 * them wrong is how the table drifts from reality:
 *
 * - `session_open` passes `allowSelf = true` unconditionally
 *   (`manage.ts:470`), so its policy's `allowSelf` is never consulted.
 * - `session_wait` passes `allowSelf = true` and `enforceArchive = false` to
 *   `authorizedTarget` (`send.ts:269`), so `allowSelf` and `allowArchived` have
 *   no effect on it; `confirm`, `targets` and the wait budget / reply fields
 *   are what it reads.
 * - `session_send` calls `deliver()`, which takes only `attribution`
 *   (`send.ts:227-232`); `whenRunning` is read by `wake()` alone
 *   (`send.ts:255`; `session_create` also reads it at `create.ts:471`). The
 *   three tools share one file, so a file-level scan cannot attribute it.
 *
 * ## What the table does not change
 *
 * It only decides which fields the page renders; the policy objects in the
 * profile stay whole. "Reset all" unsets the leaves the page displayed, and a
 * hidden field is one its tool never reads, so leaving its stored value alone
 * cannot change behaviour. A tool the table does not know (a future addition)
 * has no entry and falls back to showing every schema field, so a new tool is
 * visible before anyone updates this table; `test/client/field-model.test.ts`
 * fails until they do, and checks the tool key set, the schema order, and the
 * `policy.<field>` reads per tool.
 */
import { ToolName } from '../../shared/enums.js'

/** Root schema node whose children are one policy object per tool (`config/schema.ts`). */
export const TOOLS_SECTION_KEY = 'tools'

/**
 * Every policy field key, in the order `ToolPolicy` declares them.
 *
 * This is the vocabulary the ownership table and the copy table both spell
 * their keys with, and the set a tool's displayed fields must be a subset of.
 */
export const PolicyField = {
  Enabled: 'enabled',
  Scope: 'scope',
  Targets: 'targets',
  Confirm: 'confirm',
  AllowSelf: 'allowSelf',
  AllowArchived: 'allowArchived',
  Attribution: 'attribution',
  WhenRunning: 'whenRunning',
  Task: 'task',
  Workspace: 'workspace',
  AllowTitle: 'allowTitle',
  AllowModel: 'allowModel',
  Limit: 'limit',
  Recent: 'recent',
  Status: 'status',
  TimeoutMaxMs: 'timeoutMaxMs',
  Reply: 'reply',
  ReplyMaxChars: 'replyMaxChars',
} as const

/** One policy field key of a tool policy. */
export type PolicyFieldKey = (typeof PolicyField)[keyof typeof PolicyField]

/** Every policy field key, in `ToolPolicy` declaration order. */
export const POLICY_FIELD_KEYS: readonly PolicyFieldKey[] = Object.values(PolicyField)

/**
 * The policy fields each tool reads, in schema order.
 *
 * "Schema order" is `ToolPolicy`'s own declaration order (`config/schema.ts`:
 * enabled, scope, targets, confirm, allowSelf, allowArchived, attribution,
 * whenRunning, task, workspace, allowTitle, allowModel, limit, recent, status,
 * timeoutMaxMs, reply, replyMaxChars), not the order a tool's parameters are
 * read in: `limit` precedes `status`, `targets` precedes `confirm`, and
 * `attribution` / `whenRunning` precede `task`. The field model filters the
 * schema-walked leaves by this row, so the form and this table agree on the
 * order the Host declares.
 *
 * Keys are `ToolName` members, so a new tool in the enum fails the type check
 * here until its row is written. A tool absent from the table is not an error
 * at runtime: the page shows all of its schema fields.
 */
export const TOOL_POLICY_FIELDS: Readonly<Record<ToolName, readonly PolicyFieldKey[]>> = {
  [ToolName.SessionList]: [
    PolicyField.Enabled,
    PolicyField.Scope,
    PolicyField.Limit,
    PolicyField.Status,
  ],
  [ToolName.SessionGet]: [
    PolicyField.Enabled,
    PolicyField.Scope,
    PolicyField.Recent,
  ],
  [ToolName.SessionSearch]: [
    PolicyField.Enabled,
    PolicyField.Scope,
    PolicyField.Limit,
  ],
  [ToolName.SessionCreate]: [
    PolicyField.Enabled,
    PolicyField.Attribution,
    PolicyField.WhenRunning,
    PolicyField.Task,
    PolicyField.Workspace,
    PolicyField.AllowTitle,
    PolicyField.AllowModel,
  ],
  [ToolName.SessionUpdate]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
    PolicyField.AllowSelf,
  ],
  [ToolName.SessionClose]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
    PolicyField.AllowSelf,
  ],
  [ToolName.SessionOpen]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
  ],
  [ToolName.SessionSend]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
    PolicyField.AllowSelf,
    PolicyField.AllowArchived,
    PolicyField.Attribution,
  ],
  [ToolName.SessionWake]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
    PolicyField.AllowSelf,
    PolicyField.AllowArchived,
    PolicyField.Attribution,
    PolicyField.WhenRunning,
  ],
  [ToolName.SessionWait]: [
    PolicyField.Enabled,
    PolicyField.Targets,
    PolicyField.Confirm,
    PolicyField.TimeoutMaxMs,
    PolicyField.Reply,
    PolicyField.ReplyMaxChars,
  ],
}
