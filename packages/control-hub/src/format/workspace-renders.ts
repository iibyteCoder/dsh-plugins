/**
 * Pure renderers for the nine workspace tools.
 *
 * The tool layer owns validation, target resolution and host calls; every
 * user-visible string the workspace family prints is built here, so a wording
 * change is reviewed in one place and no tool body has to spell the
 * `control-hub:` prefix itself. Naming and layout follow `format/renders.ts`:
 * one exported renderer per result shape, tables through `formatTable`, and the
 * "nothing here" cell through {@link EMPTY_CELL}.
 *
 * The `Workspace*View` interfaces are the format layer's input contract with
 * the tools: they describe only the facts a renderer prints, never host
 * payloads or controller requests.
 */
import type { WorkspaceSummary } from '../host/contracts.js'
import {
  ToolName,
  WorkspaceHostErrorCode,
  WorkspaceSelectorFailure,
} from '../shared/enums.js'
import { controlHubText } from '../shared/errors.js'
import { MAX_ARCHIVE_LISTED_SESSIONS } from '../shared/limits.js'
import { EMPTY_CELL } from './renders.js'
import { formatTable } from './text.js'

/** The workspace tools whose policy can demand `confirm: true`. */
export type ConfirmGatedWorkspaceTool =
  | ToolName.WorkspaceDelete
  | ToolName.WorkspaceArchiveSessions

/** One row of `workspace_list`. */
export interface WorkspaceListRow {
  /** 1-based sidebar position. */
  readonly index: number
  /** Whether this is the workspace the calling session sits in. */
  readonly current: boolean
  readonly title: string
  /** Complete registry id; printed verbatim so it can be used as a selector. */
  readonly id: string
  readonly path: string
  /** Sessions this workspace accounts for. */
  readonly sessionCount: number
  /** How many of them are archived. */
  readonly archivedCount: number
  /** How many of them are pinned. */
  readonly pinnedCount: number
}

/** Input of the `workspace_list` renderer. */
export interface WorkspaceListView {
  readonly rows: readonly WorkspaceListRow[]
  /** Workspaces the configured filters hid; `0` when nothing was hidden. */
  readonly hiddenCount: number
}

/** Input of the `workspace_create` renderer. */
export interface WorkspaceCreatedView {
  readonly workspaceId: string
  /** Title the workspace carries after the call. */
  readonly title: string
  /** Title the host applied by default, before any requested rename. */
  readonly defaultTitle: string
  readonly path: string
  /** `false` means the path was already registered and nothing was created. */
  readonly created: boolean
  /** The title the caller asked for; `''` when the call named none. */
  readonly requestedTitle: string
  /** Why the requested title could not be applied; absent when it was applied. */
  readonly renameFailure?: WorkspaceFailure
}

/** Input of the `workspace_rename` renderer. */
export interface WorkspaceRenamedView {
  readonly workspaceId: string
  readonly title: string
  /** Title the workspace carried before the rename. */
  readonly previousTitle: string
  readonly path: string
}

/** One entry of a rendered sidebar order. */
export interface WorkspaceOrderEntry {
  readonly index: number
  readonly workspaceId: string
  readonly title: string
}

/** Input of the `workspace_move` renderer. */
export interface WorkspaceMovedView {
  /** Title of the workspace this call moved. */
  readonly moved: string
  /** Title of the anchor workspace; `''` when the move went to the end. */
  readonly before: string
  readonly entries: readonly WorkspaceOrderEntry[]
}

/** One entry of a rendered in-workspace session order. */
export interface WorkspaceSessionOrderEntry {
  readonly index: number
  readonly sessionId: string
}

/** Input of the `workspace_move_session` renderer. */
export interface WorkspaceSessionMovedView {
  readonly workspaceTitle: string
  readonly sessionId: string
  /** Session id of the anchor; `''` when the move went to the end. */
  readonly before: string
  readonly entries: readonly WorkspaceSessionOrderEntry[]
}

/** Input of the `workspace_delete` renderer. */
export interface WorkspaceDeletedView {
  readonly workspaceId: string
  readonly title: string
  /** Sessions the workspace accounted for when it was deleted. */
  readonly sessionCount: number
}

/** Input of the `workspace_pin_session` / `workspace_unpin_session` renderers. */
export interface WorkspacePinView {
  readonly sessionId: string
  /** `true` for a pin, `false` for an unpin. */
  readonly pinned: boolean
  /** Complete pin set after the call, most recently pinned first. */
  readonly pinnedSessionIds: readonly string[]
}

/** Input of the `workspace_archive_sessions` renderer. */
export interface WorkspaceArchivedView {
  readonly workspaceTitle: string
  /** The sessions this call archived, in workspace order. */
  readonly newlyArchivedSessionIds: readonly string[]
}

/** One active session reported by a `workspace/sessions-active` failure. */
export interface WorkspaceActiveSession {
  readonly sessionId: string
  /** Activity kinds the host reported for it (turn/subagent/job/schedule, …). */
  readonly activityKinds: readonly string[]
}

/**
 * One host failure, normalized for display.
 *
 * Extracted by the tool layer from whatever the controller threw; this module
 * decides what the caller reads.
 */
export interface WorkspaceFailure {
  /** Stable host error code, or `''` when the thrown value carried none. */
  readonly code: string
  /** Host diagnostic; may be empty when the thrown value carried none. */
  readonly message: string
  /** Active sessions of a `workspace/sessions-active` refusal. */
  readonly activeSessions: readonly WorkspaceActiveSession[]
}

/** The header cells of the `workspace_list` table. */
const LIST_HEADER = ['#', 'CURRENT', 'TITLE', 'ID', 'PATH', 'SESSIONS']

/** The header cells of a sidebar-order table. */
const ORDER_HEADER = ['#', 'TITLE', 'ID']

/** The header cells of an in-workspace session-order table. */
const SESSION_ORDER_HEADER = ['#', 'SESSION']

/** Marker of the workspace the calling session sits in. */
const CURRENT_MARKER = '[当前]'

/** How a listing row renders a workspace with no title of its own. */
const UNTITLED = '（未命名）'

/** Separator between the pinned session ids of a pin result. */
const SESSION_LIST_JOINER = '、'

/** What a delete result says about the directory and the session logs. */
const DELETE_PRESERVED_LINE = '- 目录与会话日志未动；归档/置顶集合不变'

/** The fixed warning every successful delete carries. */
const DELETE_NOTE =
  '注：若删除的是默认工作区，删除后不会再自动创建；删除不影响目录与会话日志。'

/** What an archive result says about restoring sessions. */
const ARCHIVE_RESTORE_HINT = '- 工作区保留；可用 session_open 逐个恢复'

/** The verb each confirm-gated tool's requirement text names. */
const CONFIRM_VERBS: Readonly<Record<ConfirmGatedWorkspaceTool, string>> = {
  [ToolName.WorkspaceDelete]: '删除工作区登记',
  [ToolName.WorkspaceArchiveSessions]: '归档工作区会话',
}

/** Render the `workspace_list` result. */
export function renderWorkspaceList(view: WorkspaceListView): string {
  if (view.rows.length === 0) {
    return view.hiddenCount === 0
      ? '当前没有工作区。可用 workspace_create 登记已存在目录。'
      : `没有可显示的工作区（filters 隐藏了 ${view.hiddenCount} 个）。`
  }

  const rows = view.rows.map((row) => [
    String(row.index),
    row.current ? CURRENT_MARKER : '',
    row.title === '' ? UNTITLED : row.title,
    row.id === '' ? EMPTY_CELL : row.id,
    row.path === '' ? EMPTY_CELL : row.path,
    sessionCountCell(row),
  ])
  const lines = [
    `工作区（共 ${view.rows.length} 个，按侧栏顺序）`,
    formatTable([LIST_HEADER, ...rows]),
  ]
  if (view.hiddenCount > 0) lines.push(`（另有 ${view.hiddenCount} 个工作区被 filters 隐藏）`)
  return lines.join('\n')
}

/** How one listing row counts its sessions. */
function sessionCountCell(row: WorkspaceListRow): string {
  const total = `${row.sessionCount}`
  if (row.archivedCount === 0 && row.pinnedCount === 0) return total
  return `${total}（归档 ${row.archivedCount}，置顶 ${row.pinnedCount}）`
}

/** Render the `workspace_create` result. */
export function renderWorkspaceCreated(view: WorkspaceCreatedView): string {
  // Already registered: the host keeps the existing record, so the requested
  // title must not be reported as applied either.
  if (!view.created) {
    const lines = [
      `工作区已登记，未新建：「${titleOrPath(view.title, view.path)}」`,
      `- id: ${view.workspaceId}`,
      `- title: ${titleOrPath(view.title, view.path)}`,
      `- path: ${displayPath(view.path)}`,
    ]
    if (view.requestedTitle !== '' && view.requestedTitle !== view.title) {
      lines.push(
        `- 已存在的标题保持为「${titleOrPath(view.title, view.path)}」，未改名；可用 workspace_rename 修改`,
      )
    }
    return lines.join('\n')
  }

  // Created but the requested title was rejected: a partial success, reported as
  // one, so the caller neither retries the create nor believes the rename landed.
  if (view.renameFailure !== undefined) {
    return [
      `已登记工作区（新建），但改名失败：「${titleOrPath(view.title, view.path)}」`,
      `- id: ${view.workspaceId}`,
      `- title: ${titleOrPath(view.title, view.path)}（默认标题）`,
      `- path: ${displayPath(view.path)}`,
      `- rename: 失败（${describeFailure(view.renameFailure)}）`,
      `- 提示：可稍后用 workspace_rename 重试改名`,
    ].join('\n')
  }

  const lines = [
    `已登记工作区（新建，位于侧栏最前）：「${titleOrPath(view.title, view.path)}」`,
    `- id: ${view.workspaceId}`,
    `- title: ${titleOrPath(view.title, view.path)}`,
    `- path: ${displayPath(view.path)}`,
  ]
  if (view.requestedTitle !== '' && view.defaultTitle !== view.title) {
    lines.push(`- 原名: ${titleOrPath(view.defaultTitle, view.path)}`)
  }
  return lines.join('\n')
}

/** Render the `workspace_rename` result. */
export function renderWorkspaceRenamed(view: WorkspaceRenamedView): string {
  return [
    `已重命名工作区：「${titleOrPath(view.title, view.path)}」`,
    `- id: ${view.workspaceId}`,
    `- title: ${titleOrPath(view.title, view.path)}`,
    `- 原标题: ${titleOrPath(view.previousTitle, view.path)}`,
    `- path: ${displayPath(view.path)}`,
  ].join('\n')
}

/** Render the `workspace_move` result: the complete new sidebar order. */
export function renderWorkspaceMoved(view: WorkspaceMovedView): string {
  const lines = [
    view.before === ''
      ? `已移动工作区「${view.moved}」到侧栏末尾`
      : `已移动工作区「${view.moved}」到「${view.before}」之前`,
    orderTable(view.entries),
  ]
  return lines.join('\n')
}

/** Render the `workspace_move_session` result: the workspace's session order. */
export function renderWorkspaceSessionMoved(view: WorkspaceSessionMovedView): string {
  const lines = [
    view.before === ''
      ? `已把会话 ${view.sessionId} 移到「${view.workspaceTitle}」的末尾`
      : `已把会话 ${view.sessionId} 移到「${view.workspaceTitle}」中 ${view.before} 之前`,
    formatTable([
      SESSION_ORDER_HEADER,
      ...view.entries.map((entry) => [String(entry.index), entry.sessionId]),
    ]),
  ]
  return lines.join('\n')
}

/** The numbered sidebar-order table. */
function orderTable(entries: readonly WorkspaceOrderEntry[]): string {
  return formatTable([
    ORDER_HEADER,
    ...entries.map((entry) => [
      String(entry.index),
      entry.title === '' ? UNTITLED : entry.title,
      entry.workspaceId === '' ? EMPTY_CELL : entry.workspaceId,
    ]),
  ])
}

/** Render the `workspace_delete` result. */
export function renderWorkspaceDeleted(view: WorkspaceDeletedView): string {
  return [
    `已删除工作区登记：「${titleOrPath(view.title, '')}」`,
    `- id: ${view.workspaceId}`,
    view.sessionCount === 0
      ? '- 原 0 个会话'
      : `- 原 ${view.sessionCount} 个会话 → 未分组`,
    DELETE_PRESERVED_LINE,
    DELETE_NOTE,
  ].join('\n')
}

/** Render the `workspace_pin_session` / `workspace_unpin_session` result. */
export function renderWorkspacePin(view: WorkspacePinView): string {
  const action = view.pinned ? '已置顶会话' : '已取消置顶会话'
  const pinned = view.pinnedSessionIds
  const current =
    pinned.length === 0
      ? '- 当前没有置顶会话'
      : `- 当前置顶 ${pinned.length} 个：${pinned.join(SESSION_LIST_JOINER)}`
  return [`${action} ${view.sessionId}`, current].join('\n')
}

/** Render the `workspace_archive_sessions` result. */
export function renderWorkspaceArchived(view: WorkspaceArchivedView): string {
  const archived = view.newlyArchivedSessionIds
  if (archived.length === 0) {
    return [
      `没有需要归档的会话（工作区「${view.workspaceTitle}」的会话都已归档）。`,
      `- 工作区「${view.workspaceTitle}」保留`,
    ].join('\n')
  }

  const listed = archived.slice(0, MAX_ARCHIVE_LISTED_SESSIONS)
  const enumeration =
    archived.length > listed.length
      ? `${listed.join(SESSION_LIST_JOINER)}…等共 ${archived.length} 个`
      : listed.join(SESSION_LIST_JOINER)
  return [
    `已归档 ${archived.length} 个会话（工作区「${view.workspaceTitle}」保留）`,
    `- 本次归档: ${enumeration}`,
    ARCHIVE_RESTORE_HINT,
  ].join('\n')
}

/** Why a required argument cannot be blank. */
export function renderRequiredArgument(name: string): string {
  return controlHubText(`${name} is required`)
}

/** Why a `workspace` argument with no title/id/path hit cannot be used. */
export function renderWorkspaceNotFound(needle: string): string {
  return controlHubText(`工作区不存在: "${needle}"（可用 workspace_list 查看）`)
}

/** Why several workspaces share the requested title. */
export function renderWorkspaceAmbiguous(
  needle: string,
  candidates: readonly WorkspaceSummary[],
): string {
  const lines = candidates.map((candidate) => {
    const id = typeof candidate.id === 'string' ? candidate.id : EMPTY_CELL
    const title = typeof candidate.title === 'string' ? candidate.title : UNTITLED
    const path = typeof candidate.path === 'string' ? candidate.path : EMPTY_CELL
    return `  ${id}  ${title}  ${path}`
  })
  return controlHubText(
    [`工作区标题匹配到多个: "${needle}"；请改用 id：`, ...lines].join('\n'),
  )
}

/** Why a workspace hidden by the configured filters is refused as a target. */
export function renderWorkspaceHidden(name: string): string {
  return controlHubText(`工作区「${name}」被配置的 filters 隐藏，未执行任何写入。`)
}

/** Why a confirm-gated workspace call did not run. */
export function renderConfirmRequired(tool: ConfirmGatedWorkspaceTool, name: string): string {
  return controlHubText(`需要 confirm: true 才能${CONFIRM_VERBS[tool]}「${name}」（${tool}）。`)
}

/** Why a workspace cannot be moved before itself. */
export function renderMoveBeforeSelf(name: string): string {
  return controlHubText(`不能把工作区「${name}」移到自身之前。`)
}

/** Why a session cannot be reordered inside a workspace it does not belong to. */
export function renderSessionNotInWorkspace(sessionId: string, workspaceTitle: string): string {
  return controlHubText(
    `会话 ${sessionId} 不在工作区「${workspaceTitle}」中；可先用 session_update.workspace 移入（要求会话 cwd 等于工作区 path）。`,
  )
}

/** Why a reorder anchor session is not usable. */
export function renderAnchorSessionNotInWorkspace(
  beforeSessionId: string,
  workspaceTitle: string,
): string {
  return controlHubText(`锚点会话 ${beforeSessionId} 不在工作区「${workspaceTitle}」中。`)
}

/** Why a session cannot be moved before itself. */
export function renderSessionBeforeSelf(sessionId: string): string {
  return controlHubText(`不能把会话 ${sessionId} 移到自身之前。`)
}

/**
 * A workspace-tool host failure (contract §4.2 S2).
 *
 * Names the action, the target and the host's own message; a stable host code is
 * carried in front of the message so the caller can act on it.
 */
export function renderWorkspaceToolFailure(
  tool: ToolName,
  target: string,
  failure: WorkspaceFailure,
): string {
  return controlHubText(`${tool} failed for workspace "${target}": ${describeFailure(failure)}`)
}

/** A session-targeted workspace-tool host failure (`pin`/`unpin`). */
export function renderSessionToolFailure(
  tool: ToolName,
  sessionId: string,
  failure: WorkspaceFailure,
): string {
  // The host refuses pinning an archived session with the generic bad-request
  // code, so that code is what tells the caller the recovery path.
  const hint =
    failure.code === WorkspaceHostErrorCode.BadRequest
      ? '；若该会话已归档，可用 session_open 恢复后再试'
      : ''
  return controlHubText(`${tool} failed for session "${sessionId}": ${describeFailure(failure)}${hint}`)
}

/**
 * A refused `workspace_archive_sessions`.
 *
 * A `workspace/sessions-active` refusal wrote nothing and the plugin never stops
 * a session on its own, so the text names every active session, says that
 * nothing was archived, and points at the two supported ways forward.
 */
export function renderArchiveSessionsFailure(
  workspaceTitle: string,
  failure: WorkspaceFailure,
): string {
  if (failure.activeSessions.length === 0) {
    return [
      `没有归档任何会话：工作区「${workspaceTitle}」的归档请求被宿主拒绝`,
      `- 原因: ${describeFailure(failure)}`,
      '- 提示: 可用 session_list status=running 查看正在运行的会话，等它们空闲后重试',
    ].join('\n')
  }

  const active = failure.activeSessions.map((session) =>
    session.activityKinds.length === 0
      ? session.sessionId
      : `${session.sessionId}（${session.activityKinds.join(SESSION_LIST_JOINER)}）`,
  )
  return [
    `没有归档任何会话：工作区「${workspaceTitle}」有活跃会话（未写入）`,
    `- 活跃会话: ${active.join(SESSION_LIST_JOINER)}`,
    `- 原因: ${describeFailure(failure)}`,
    '- 提示: 等待这些会话空闲后重试；或用 session_close（走 stopActivity: true）逐个关闭；也可用 session_list status=running 查看',
  ].join('\n')
}

/** Render the selector miss of a `workspace` argument that named nothing unique. */
export function renderWorkspaceSelectorMiss(
  needle: string,
  reason: WorkspaceSelectorFailure,
  candidates: readonly WorkspaceSummary[],
): string {
  switch (reason) {
    case WorkspaceSelectorFailure.EmptyNeedle:
      return renderRequiredArgument('workspace')
    case WorkspaceSelectorFailure.Ambiguous:
      return renderWorkspaceAmbiguous(needle, candidates)
    case WorkspaceSelectorFailure.NotFound:
      return renderWorkspaceNotFound(needle)
  }
}

/** How a failure's code, message and active sessions read as one sentence. */
function describeFailure(failure: WorkspaceFailure): string {
  const message = failure.message === '' ? 'unknown host error' : failure.message
  return failure.code === '' ? message : `${failure.code}: ${message}`
}

/** The display name of a workspace: its non-empty title, else the empty-cell mark. */
function titleOrPath(title: string, path: string): string {
  if (title !== '') return title
  return path === '' ? EMPTY_CELL : path
}

/** The display spelling of a path; `-` when the record carries none. */
function displayPath(path: string): string {
  return path === '' ? EMPTY_CELL : path
}
