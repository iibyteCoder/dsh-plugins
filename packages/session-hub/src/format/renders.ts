/**
 * Pure renderers for tool results.
 *
 * Tools own validation and host calls; every user-visible string is built
 * here so text changes are reviewable in one place.
 */
import type { ContentBlock } from '@deepseek-ai/dsh-llm'

import {
  ChangeKind,
  ErrorCode,
  PermissionSource,
  SessionEventKind,
  WaitOutcome,
  WorkspaceAttribution,
  WorkspaceMoveKind,
} from '../shared/enums.js'
import { sessionHubError } from '../shared/errors.js'
import { MAX_RECENT_MESSAGE_CHARS, MAX_REPLY_CHARS, SEARCH_SNIPPET_CHARS } from '../shared/limits.js'
import type {
  ChangeView,
  CreatedSessionView,
  ModelSelection,
  PermissionOutcome,
  SearchView,
  SessionDetail,
  SessionListView,
  SessionMessageView,
  UpdatedSessionView,
  WorkspaceChangeView,
  WorkspaceResolution,
  WorkspaceSummary,
} from '../shared/types.js'
import { formatTable, formatTime, truncateText } from './text.js'

/**
 * The cell text of a column whose value is unknown.
 *
 * Every listing column and detail line spells "nothing here" this way, so the
 * character lives in one place instead of in each renderer that needs it.
 */
export const EMPTY_CELL = '-'

const LIST_HEADER = [
  'ID',
  'TITLE',
  'WORKSPACE',
  'CWD',
  'STATUS',
  'MODEL',
  'PERMISSION',
  'OWNER',
  'UPDATED',
]

/** How a create result explains *why* the new session got its preset. */
const PERMISSION_SOURCE_LABELS: Readonly<Record<PermissionSource, string>> = {
  [PermissionSource.Explicit]: '显式指定',
  [PermissionSource.Inherited]: '继承自创建者会话',
  [PermissionSource.Default]: '配置默认',
  [PermissionSource.Unspecified]: '',
}

const SEARCH_HEADER = ['ID', 'TITLE', 'SNIPPET']

/** The output projection shared by every tool: the result string as text. */
export function renderText(_args: unknown, value: unknown): ContentBlock[] {
  return [{ type: 'text', text: String(value ?? '') }]
}

/** Render the `session_list` result. */
export function renderSessionList(view: SessionListView): string {
  // An offset past the matching set is the same "nothing here" as an empty
  // filter result: the caller asked for a page that does not exist.
  if (view.total === 0 || view.rows.length === 0) return '未找到匹配的会话。'

  const rows = view.rows.map((row) => [
    row.id,
    row.title === '' ? EMPTY_CELL : row.title,
    row.workspace,
    row.cwd === '' ? EMPTY_CELL : row.cwd,
    row.status,
    row.model === '' ? EMPTY_CELL : row.model,
    row.permission === '' ? EMPTY_CELL : row.permission,
    row.owner,
    formatTime(row.updatedAt),
  ])
  const table = formatTable([LIST_HEADER, ...rows])
  const shown = view.rows.length
  const lines = [table, '', listFooter(view, shown)]
  // The paging hint only appears once a page was actually skipped: the
  // unpaged footer stays exactly as it always was.
  const hidden = view.total - view.offset - shown
  if (view.offset > 0 && hidden > 0) lines.push(`还有 ${hidden} 条未显示，增大 offset 继续`)
  return lines.join('\n')
}

/**
 * The name a result uses for a workspace: its title, else its path.
 * A title is what a caller recognizes, but the registry makes it optional, so
 * the path — the durable field next to it — is the honest fallback.
 */
export function workspaceName(workspace: WorkspaceSummary): string {
  const title = workspace.title
  if (typeof title === 'string' && title.trim() !== '') return title
  const candidate = workspace.path
  return typeof candidate === 'string' ? candidate : ''
}

/** How a listing cell marks a workspace name that only a containing path produced. */
const INFERRED_MARKER = '(推断)'

/**
 * The workspace cell of one listing row, marked when the name is only inferred.
 *
 * A registered session shows the plain group name. A session that merely lives
 * inside a workspace's path shows `名字 (推断)`: the host has no membership for
 * it, and a session moved out of its group keeps that path, so the marker is
 * what keeps the listing from claiming a registration that no longer exists.
 * `-` means no workspace applies at all.
 */
export function renderWorkspaceCell(resolution: WorkspaceResolution): string {
  const { workspace, attribution } = resolution
  if (workspace === null || attribution === WorkspaceAttribution.None) return EMPTY_CELL
  const name = workspaceName(workspace)
  if (name === '') return EMPTY_CELL
  return attribution === WorkspaceAttribution.Inferred ? `${name} ${INFERRED_MARKER}` : name
}

/**
 * The `session_list` summary line.
 *
 * Without an offset the classic `共 N 个会话（显示 M 个）` line is kept; paging
 * instead reports the 1-based window and the total match count, so the caller
 * can tell which slice it got and how far the matching set still extends.
 */
function listFooter(view: SessionListView, shown: number): string {
  if (view.offset === 0) return `共 ${view.total} 个会话（显示 ${shown} 个）`
  const first = view.offset + 1
  const last = view.offset + shown
  return `共 ${view.total} 个会话（第 ${first}–${last} 条，共 ${view.total} 条匹配）`
}

/** Render the `session_search` result. */
export function renderSearchResults(view: SearchView): string {
  if (view.hits.length === 0) return '没有匹配的会话。'

  const rows = view.hits.map((hit) => [
    hit.sessionId,
    hit.title === '' ? EMPTY_CELL : hit.title,
    truncateText(hit.snippet, SEARCH_SNIPPET_CHARS),
  ])
  // `total` counts the raw host hits, `view.hits` is already collapsed to one
  // row per session, and `shown` is how many rows the table actually renders.
  const sessions = view.hits.length
  const shown = rows.length
  const lines = [
    formatTable([SEARCH_HEADER, ...rows]),
    '',
    `共 ${view.total} 条命中，涉及 ${sessions} 个会话（显示 ${shown} 个）`,
  ]
  if (view.hasMore) lines.push('（还有更多结果，请缩小查询）')
  return lines.join('\n')
}

/** Render the `session_get` result. */
export function renderSessionDetail(detail: SessionDetail): string {
  const lines = [
    `会话 ${detail.id}`,
    `- id: ${detail.id}`,
    `- createdAt: ${formatTime(detail.createdAt)}`,
    `- cwd: ${displayValue(detail.cwd)}`,
    `- parentSession: ${displayValue(detail.parentSession)}`,
    `- origin: ${displayValue(detail.origin)}`,
    `- agentPreset: ${displayValue(detail.agentPreset)}`,
    `- model: ${displayValue(detail.model)}`,
    `- permission: ${displayValue(detail.permission)}`,
    `- status: ${detail.status}`,
    `- owner: ${detail.owner}`,
  ]

  if (detail.recentMessages.length > 0) {
    lines.push('', '最近消息：')
    detail.recentMessages.forEach((message, index) => {
      lines.push(`${index + 1}. ${renderRecentMessage(message)}`)
    })
  }

  return lines.join('\n')
}

/**
 * One recent message line, tagged with its role.
 *
 * A message without text still carries information: a pure tool call shows the
 * tool names it invoked, and a reasoning-only message says so instead of
 * pretending to be empty.
 */
function renderRecentMessage(message: SessionMessageView): string {
  const role = message.type === SessionEventKind.UserMessage ? 'user' : 'assistant'
  const label = role === 'user' && message.kind !== '' ? `${role}:${message.kind}` : role
  const text = truncateText(message.text, MAX_RECENT_MESSAGE_CHARS)
  return `[${label}] ${text === '' ? renderEmptyMessageBody(message) : text}`
}

/** Placeholder body of a message that rendered no text. */
function renderEmptyMessageBody(message: SessionMessageView): string {
  if (message.toolCalls.length > 0) return `(工具调用: ${message.toolCalls.join(', ')})`
  if (message.hasReasoning) return '(仅推理内容)'
  return '(无文本内容)'
}

/** Render the `session_wait` result. */
export function renderWait(
  sessionId: string,
  outcome: WaitOutcome,
  timeoutMs: number,
  reply: string,
  replyMaxChars: number = MAX_REPLY_CHARS,
): string {
  if (outcome === WaitOutcome.Archived) return `会话 ${sessionId} 已归档，不会运行`
  if (outcome === WaitOutcome.Cold) return `会话 ${sessionId} 空闲（未加载）`
  if (outcome === WaitOutcome.NotFound) {
    return sessionHubError(ErrorCode.SessionNotFound, `session "${sessionId}" not found`)
  }
  if (outcome === WaitOutcome.Timeout) {
    return sessionHubError(
      ErrorCode.WaitTimeout,
      `session "${sessionId}" did not become idle within ${timeoutMs}ms`,
    )
  }

  const idle = `会话 ${sessionId} 已空闲`
  const text = truncateText(reply, replyMaxChars)
  return text === '' ? idle : `${idle}\n- reply: ${text}`
}

/** Render the `session_close` result. */
export function renderClosed(sessionId: string): string {
  return `已关闭会话 ${sessionId}（已归档，可用 session_open 恢复）`
}

/** Render the `session_open` result. */
export function renderOpened(sessionId: string): string {
  return `已恢复会话 ${sessionId}`
}

/** Render the selected model, including the reasoning effort when set. */
export function renderModelSelection(selection: ModelSelection): string {
  const base = `${selection.provider}/${selection.model}`
  return selection.reasoningEffort === undefined ? base : `${base} (${selection.reasoningEffort})`
}

/** How a change line reads when the change failed. */
const CHANGE_FAILED = '失败'

/**
 * How a rename failure reads.
 *
 * Renaming has always reported `设置失败` while every other change reports
 * `失败`. The create/update texts are pinned by the suite, so the difference
 * stays in one constant instead of in two hand-written branches.
 */
const TITLE_CHANGE_FAILED = '设置失败'

/**
 * Render one change as its own result line.
 *
 * `Skipped` renders nothing: a change the caller did not ask for has no line of
 * its own, and must not read like a change that succeeded. Create and update
 * both render through here, so a new change state can never be spelled one way
 * in the create result and another way in the update result.
 */
export function renderChangeLine(
  label: string,
  change: ChangeView<string>,
  failed: string = CHANGE_FAILED,
): string | undefined {
  switch (change.kind) {
    case ChangeKind.Applied:
      return `- ${label}: ${change.value}`
    case ChangeKind.Failed:
      return `- ${label}: ${failed}（${change.error}）`
    case ChangeKind.Skipped:
      return undefined
  }
}

/** Append one rendered change line, unless the change was not requested. */
function appendChange(lines: string[], line: string | undefined): void {
  if (line === undefined) return
  lines.push(line)
}

/** Project the value of an applied change for display; the other states are unchanged. */
function mapChangeValue<T>(
  change: ChangeView<T>,
  display: (value: T) => string,
): ChangeView<string> {
  if (change.kind !== ChangeKind.Applied) return change
  return { kind: ChangeKind.Applied, value: display(change.value) }
}

/** Render the `session_create` result. */
export function renderCreated(view: CreatedSessionView): string {
  const lines = [
    `已创建会话 ${view.sessionId}`,
    `- workspace: ${view.workspace}`,
    `- cwd: ${view.cwd}`,
    `- agentPreset: ${view.agentPreset}`,
    `- owner: ${view.owner}`,
  ]
  appendChange(lines, renderChangeLine('title', view.title, TITLE_CHANGE_FAILED))
  // A create result names the selected model by provider and id only; an update
  // result also names the reasoning effort (see `renderModelSelection`).
  appendChange(
    lines,
    renderChangeLine(
      'model',
      mapChangeValue(view.model, (selection) => `${selection.provider}/${selection.model}`),
    ),
  )
  appendPermission(lines, view.permission, true)
  lines.push(`- started: ${view.started}`)
  return lines.join('\n')
}

/** The `session_update` result header, before the session id it names. */
const UPDATED_HEADER = '已更新会话'

/**
 * What an update header adds when a requested change failed.
 *
 * A failed change already has its own line, but the header is what a caller
 * reads to decide whether the call succeeded: without this marker, a rejected
 * workspace move or preset still reads as an applied update.
 */
const PARTIAL_FAILURE_MARKER = '（部分失败）'

/**
 * Render the `session_update` result.
 *
 * `partialFailure` says whether any requested change failed; the successful
 * changes are still listed either way, because the session itself was updated
 * and the caller needs to see which parts did land.
 */
export function renderUpdated(view: UpdatedSessionView, partialFailure: boolean): string {
  const lines = [
    partialFailure
      ? `${UPDATED_HEADER} ${view.sessionId}${PARTIAL_FAILURE_MARKER}`
      : `${UPDATED_HEADER} ${view.sessionId}`,
  ]
  appendChange(lines, renderChangeLine('title', view.title, TITLE_CHANGE_FAILED))
  appendChange(lines, renderChangeLine('model', mapChangeValue(view.model, renderModelSelection)))
  appendPermission(lines, view.permission, false)
  appendWorkspace(lines, view.workspace)
  return lines.join('\n')
}

/**
 * The permission line of a create/update result.
 *
 * `explainSource` adds the decision source, which a create result needs because
 * an inherited preset is otherwise indistinguishable from a configured one. An
 * update result is always the caller's own explicit request, so it does not.
 * A failed apply keeps its reason: the session still exists, so the call only
 * looks successful when the failure is visible.
 */
function appendPermission(
  lines: string[],
  outcome: PermissionOutcome | undefined,
  explainSource: boolean,
): void {
  if (outcome === undefined) return
  if (!outcome.applied) {
    lines.push(`- permission: 失败（${outcome.error ?? ''}）`)
    return
  }
  const label = explainSource ? PERMISSION_SOURCE_LABELS[outcome.source] : ''
  lines.push(label === '' ? `- permission: ${outcome.preset}` : `- permission: ${outcome.preset}（${label}）`)
}

/** How `session_update` describes a workspace-membership result. */
const WORKSPACE_LEFT_ALL = '已移出分组'
const WORKSPACE_UNGROUPED = '本来就不在分组中'
const WORKSPACE_UNCHANGED = '（无变化）'
const WORKSPACE_LEFT_JOINER = '、'

/**
 * The workspace line of an update result.
 *
 * The four shapes are the four possible answers: moved into a group (naming the
 * groups it left), already there, moved out of every group, and refused. A move
 * always names the destination, so a "which group is it in now?" question is
 * answered by the same line that reports the change.
 */
function appendWorkspace(lines: string[], change: WorkspaceChangeView | undefined): void {
  if (change === undefined) return
  if ('error' in change) {
    lines.push(`- workspace: 失败（${change.error}）`)
    return
  }

  switch (change.kind) {
    case WorkspaceMoveKind.Attach: {
      const moved =
        change.left.length === 0 ? '' : `（已移出 ${change.left.join(WORKSPACE_LEFT_JOINER)}）`
      lines.push(`- workspace: ${change.workspace}${moved}`)
      return
    }
    case WorkspaceMoveKind.Detach:
      lines.push(`- workspace: ${WORKSPACE_LEFT_ALL}`)
      return
    case WorkspaceMoveKind.Noop: {
      const current = change.workspace === '' ? WORKSPACE_UNGROUPED : change.workspace
      lines.push(`- workspace: ${current}${WORKSPACE_UNCHANGED}`)
      return
    }
  }
}

function displayValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return EMPTY_CELL
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (typeof value === 'object') {
    const record = value as { readonly id?: unknown; readonly kind?: unknown }
    if (typeof record.id === 'string') return record.id
    if (typeof record.kind === 'string') return record.kind
    return EMPTY_CELL
  }
  return EMPTY_CELL
}
