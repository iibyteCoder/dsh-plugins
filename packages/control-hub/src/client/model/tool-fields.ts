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
 * | workspace_list, workspace_create, workspace_rename, workspace_move, workspace_delete, workspace_move_session, workspace_pin_session, workspace_unpin_session, workspace_archive_sessions | `src/tools/workspace.ts` | the nine workspace tool handlers |
 *
 * Every tool also reads `enabled` — not in its own file but in
 * `src/tools/registry.ts`, which drops a disabled tool from the registration
 * surface; that field is listed first for every tool.
 *
 * The nine workspace tools are frozen by `contract.md` §6 instead of a
 * per-tool `policy.<field>` read: every one of them reads `enabled` through
 * the registry filter, and only `workspace_delete` and
 * `workspace_archive_sessions` read `confirm` (the §5 confirmation gate,
 * whose per-tool default is `always`). The other policy fields do not apply to
 * a workspace tool — they are neither read nor shown.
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
  [ToolName.WorkspaceList]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceCreate]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceRename]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceMove]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceDelete]: [
    PolicyField.Enabled,
    PolicyField.Confirm,
  ],
  [ToolName.WorkspaceMoveSession]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspacePinSession]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceUnpinSession]: [
    PolicyField.Enabled,
  ],
  [ToolName.WorkspaceArchiveSessions]: [
    PolicyField.Enabled,
    PolicyField.Confirm,
  ],
}

/**
 * The two rail sections the config console groups its tools into.
 *
 * The page has two product surfaces — session management and workspace
 * management — so the rail lists them as two headed segments ("会话工具" /
 * "工作区工具") instead of one flat list of nineteen rows. The values are the
 * section ids used by `FieldGroup.section`, `toolSections()` and the rail; the
 * Chinese headings live in `field-copy.ts` (`TOOL_SECTION_COPY`).
 */
export enum ToolSection {
  /** The ten session-management tools (`session_*`). */
  Session = 'session',
  /** The nine workspace-management tools (`workspace_*`). */
  Workspace = 'workspace',
}

/** The rail's section order: session tools first, then workspace tools. */
export const TOOL_SECTIONS: readonly ToolSection[] = [
  ToolSection.Session,
  ToolSection.Workspace,
]

/**
 * Which rail section each tool belongs to.
 *
 * Keyed by `ToolName`, so a new tool fails the type check here until its
 * section is chosen — the same totality the field table above enforces. The
 * plugin-wide group is not a tool and has no entry here.
 */
export const TOOL_SECTION: Readonly<Record<ToolName, ToolSection>> = {
  [ToolName.SessionList]: ToolSection.Session,
  [ToolName.SessionGet]: ToolSection.Session,
  [ToolName.SessionCreate]: ToolSection.Session,
  [ToolName.SessionUpdate]: ToolSection.Session,
  [ToolName.SessionClose]: ToolSection.Session,
  [ToolName.SessionOpen]: ToolSection.Session,
  [ToolName.SessionSend]: ToolSection.Session,
  [ToolName.SessionWake]: ToolSection.Session,
  [ToolName.SessionWait]: ToolSection.Session,
  [ToolName.SessionSearch]: ToolSection.Session,
  [ToolName.WorkspaceList]: ToolSection.Workspace,
  [ToolName.WorkspaceCreate]: ToolSection.Workspace,
  [ToolName.WorkspaceRename]: ToolSection.Workspace,
  [ToolName.WorkspaceMove]: ToolSection.Workspace,
  [ToolName.WorkspaceDelete]: ToolSection.Workspace,
  [ToolName.WorkspaceMoveSession]: ToolSection.Workspace,
  [ToolName.WorkspacePinSession]: ToolSection.Workspace,
  [ToolName.WorkspaceUnpinSession]: ToolSection.Workspace,
  [ToolName.WorkspaceArchiveSessions]: ToolSection.Workspace,
}

/**
 * The rail section of one tool.
 *
 * A plain `string` lookup is total: an id that is not a known tool (the
 * plugin-wide group, or a tool a hand-built schema invents) has no section.
 * @param tool - the tool's schema key.
 * @returns its section, or `undefined` when the id is not a tool in the table.
 */
export function toolSectionOf(tool: string): ToolSection | undefined {
  if (!Object.hasOwn(TOOL_SECTION, tool)) return undefined
  return TOOL_SECTION[tool as ToolName]
}
