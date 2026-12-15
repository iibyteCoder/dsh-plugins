/**
 * What the configuration section renders, derived without React.
 *
 * The panel and its two child components are `.tsx`, and no type checker reads
 * `.tsx` in this package (`tsconfig.json` excludes `src/client`; the build
 * hands `.tsx` straight to esbuild). So everything a component would otherwise
 * have to decide — which frame to show, how many edits are staged, what a save
 * failure says, how a stored value becomes the text a control shows and back —
 * lives here, as pure functions the tests can pin.
 *
 * Two rules are load-bearing:
 *
 * - **The draft is the only edit state.** A field's staged value is the draft
 *   entry when there is one and the value in effect otherwise, so "changed" and
 *   "unchanged" can never disagree with what the control shows.
 * - **The page never invents a value.** A control that cannot parse its input
 *   reports "no value" (`undefined`) instead of a guess, and the caller leaves
 *   the staged value alone; the Host stays the only validator.
 */
import { diffDraft, pathKey } from '../model/draft.js'
import { buildFieldGroups, type FieldDescriptor, type FieldGroup } from '../model/field-model.js'
import type { ConfigNode } from '../model/schema-tree.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  type SaveOutcome,
  type SettingsSnapshot,
} from '../transport/settings.js'

/** Which body the section renders right now. */
export enum ConfigFrame {
  /** No snapshot yet: render the loading line instead of controls. */
  Loading = 'loading',
  /** No form for this namespace, or no settings service: say so, render nothing editable. */
  Unavailable = 'unavailable',
  /** The form is available: render the controls (disabled while the document is read-only). */
  Form = 'form',
}

/** The fixed copy the section renders; the plugin ships one language, as its tools do. */
export interface ConfigCopy {
  /** Section title. */
  readonly title: string
  /** One-liner for a `summary` view. */
  readonly summary: string
  /** Rendered while the first snapshot is on its way. */
  readonly loading: string
  /** Rendered when this namespace cannot be configured. */
  readonly unavailable: string
  /** Rendered above the controls while the document refuses writes. */
  readonly readOnly: string
  /** The save control. */
  readonly save: string
  /** The save control while a save is crossing the wire. */
  readonly saving: string
  /** The whole-section reset control. */
  readonly resetAll: string
  /** One group's reset control. */
  readonly resetGroup: string
  /** Append one row to a string list. */
  readonly add: string
  /** Remove one row from a string list. */
  readonly remove: string
  /** Re-read the Host: the offered next step after a stale draft or a failed load. */
  readonly reload: string
  /** Notice after the draft went stale under another writer. */
  readonly conflict: string
  /** Notice after the Host refused a value. */
  readonly rejected: string
  /** Notice after the call itself failed. */
  readonly failed: string
  /** Fallback message when the Host gave no reason with a refusal or a failure. */
  readonly noReason: string
  /** Rendered when the schema yields no editable field. */
  readonly empty: string
  /** Rendered in a group whose markup threw, in place of blanking the section. */
  readonly renderFailed: string
}

/** The section's copy, in one place so the two child components cannot drift apart. */
export const CONFIG_COPY: ConfigCopy = {
  title: '会话管理器配置',
  summary: '跨会话工具与会话策略的配置，在插件详情页里编辑。',
  loading: '配置加载中…',
  unavailable: '配置服务不可用',
  readOnly: '当前部署的配置为只读，控件不可编辑。',
  save: '保存',
  saving: '保存中…',
  resetAll: '重置全部',
  resetGroup: '重置',
  add: '添加',
  remove: '删除',
  reload: '重新加载',
  conflict: '配置已被其它地方修改，请重新加载',
  rejected: 'Host 拒绝了这次保存',
  failed: '保存请求失败',
  noReason: '（Host 未给出原因）',
  empty: '这个命名空间里没有可编辑的字段。',
  renderFailed: '这一分组渲染失败，其余分组不受影响。',
}

/** Count separator between a number and its unit; the page writes "3 项未保存". */
const COUNT_SEPARATOR = ' '

/**
 * Decide which body the section renders.
 * @param availability - the page-level state derived from one snapshot.
 * @returns the frame; a read-only form still renders its controls (disabled).
 */
export function configFrame(availability: SettingsAvailability): ConfigFrame {
  if (availability === SettingsAvailability.Pending) return ConfigFrame.Loading
  if (availability === SettingsAvailability.Unavailable) return ConfigFrame.Unavailable
  return ConfigFrame.Form
}

/**
 * The header's unsaved marker.
 * @param count - how many leaves the draft changes.
 * @returns the marker text, or `undefined` while nothing is staged.
 */
export function unsavedLabel(count: number): string | undefined {
  return count === 0 ? undefined : `${count}${COUNT_SEPARATOR}项未保存`
}

/**
 * One group's changed marker.
 * @param count - how many of the group's leaves the draft changes.
 * @returns the badge text, or `undefined` while the group is untouched.
 */
export function groupChangeLabel(count: number): string | undefined {
  return count === 0 ? undefined : `已改${COUNT_SEPARATOR}${count}${COUNT_SEPARATOR}项`
}

/**
 * The notice bar's text for one save attempt.
 * @param outcome - what the attempt reached.
 * @returns the text, or `undefined` when the save landed and nothing needs saying.
 */
export function saveNotice(outcome: SaveOutcome): string | undefined {
  if (outcome.kind === SaveOutcomeKind.Applied) return undefined
  if (outcome.kind === SaveOutcomeKind.Conflict) return CONFIG_COPY.conflict
  const head = outcome.kind === SaveOutcomeKind.Rejected ? CONFIG_COPY.rejected : CONFIG_COPY.failed
  const reason = outcome.message
  return reason === undefined || reason === '' ? `${head}${CONFIG_COPY.noReason}` : `${head}：${reason}`
}

/**
 * The page's field groups for one snapshot.
 * @param schema - the namespace schema tree, when the mirror answered.
 * @param snapshot - the snapshot whose value and base trees the fields read.
 * @returns the groups; no schema yields no groups.
 */
export function fieldsFor(schema: ConfigNode | undefined, snapshot: SettingsSnapshot): readonly FieldGroup[] {
  if (schema === undefined) return []
  return buildFieldGroups(schema, snapshot.value, snapshot.base)
}

/**
 * Flatten every group's leaves, in page order.
 * @param groups - the page's groups.
 * @returns the leaves, so a whole-page plan needs no walk of its own.
 */
export function leavesOf(groups: readonly FieldGroup[]): readonly FieldDescriptor[] {
  const leaves: FieldDescriptor[] = []
  for (const group of groups) leaves.push(...group.fields)
  return leaves
}

/**
 * How many leaves a draft would write.
 * @param fields - the leaves to diff.
 * @param draft - staged values keyed by `pathKey`.
 * @returns the number of ops the save plan would carry.
 */
export function changeCount(fields: readonly FieldDescriptor[], draft: ReadonlyMap<string, unknown>): number {
  return diffDraft(fields, draft).ops.length
}

/**
 * The value a control shows for one field: the staged value, or the one in effect.
 * @param field - the leaf.
 * @param draft - staged values keyed by `pathKey`.
 * @returns the staged value when there is one, otherwise the field's own.
 */
export function stagedValue(field: FieldDescriptor, draft: ReadonlyMap<string, unknown>): unknown {
  const key = pathKey(field.path)
  return draft.has(key) ? draft.get(key) : field.value
}

/**
 * Drop one group's staged values, keeping every other group's edits.
 * @param draft - staged values keyed by `pathKey`.
 * @param group - the group that was just saved or reset.
 * @returns a new draft without that group's entries.
 */
export function withoutGroup(
  draft: ReadonlyMap<string, unknown>,
  group: FieldGroup,
): ReadonlyMap<string, unknown> {
  const next = new Map(draft)
  for (const field of group.fields) next.delete(pathKey(field.path))
  return next
}

/**
 * Whether a stored value reads as "on".
 * @param value - the stored value.
 * @returns the toggle state.
 */
export function toggleValue(value: unknown): boolean {
  return value === true
}

/**
 * The text a text input or a select control shows for one stored value.
 * @param value - the stored value.
 * @returns its text form; `undefined` and `null` show as empty.
 */
export function textValue(value: unknown): string {
  return value === undefined || value === null ? '' : String(value)
}

/**
 * The value a select control's option carries.
 *
 * Select elements only speak strings, but a closed value set may hold numbers,
 * so the option's own value decides the type: a select that wrote `'30'` for a
 * number field would be refused by the Host's schema.
 * @param field - the select's leaf.
 * @param text - the chosen option's text.
 * @returns the option's value, or the text when no option matches.
 */
export function selectValue(field: FieldDescriptor, text: string): unknown {
  for (const option of field.options ?? []) if (String(option.value) === text) return option.value
  return text
}

/**
 * The text a number input shows for one stored value.
 * @param value - the stored value.
 * @returns its text form; a non-number shows as empty rather than as `NaN`.
 */
export function numericText(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

/**
 * The number a number input's text means.
 *
 * An empty or unparseable draft yields `undefined` — the caller then leaves the
 * staged value alone, so a half-typed number never reaches the plan.
 * @param text - the input's text.
 * @returns the finite number, or `undefined`.
 */
export function numericValue(text: string): number | undefined {
  if (text.trim() === '') return undefined
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * The rows a string-list control shows.
 * @param value - the stored value.
 * @returns one text per element; a non-array shows as an empty list.
 */
export function listRows(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => (entry === null || entry === undefined ? '' : String(entry)))
}

/**
 * Replace one string-list row.
 * @param rows - the current rows.
 * @param index - the row to replace.
 * @param text - the new text.
 * @returns a new list; an out-of-range index returns the rows unchanged.
 */
export function listWith(rows: readonly string[], index: number, text: string): readonly string[] {
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) return rows
  return rows.map((row, at) => (at === index ? text : row))
}

/**
 * Remove one string-list row.
 * @param rows - the current rows.
 * @param index - the row to remove.
 * @returns a new list; an out-of-range index returns the rows unchanged.
 */
export function listWithout(rows: readonly string[], index: number): readonly string[] {
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) return rows
  return rows.filter((_, at) => at !== index)
}

/**
 * Append one empty string-list row.
 * @param rows - the current rows.
 * @returns a new list with a blank row the user can fill.
 */
export function listAppended(rows: readonly string[]): readonly string[] {
  return [...rows, '']
}
