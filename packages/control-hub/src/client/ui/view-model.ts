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
import {
  FieldControlKind,
  GLOBAL_GROUP_ID,
  buildFieldGroups,
  type FieldDescriptor,
  type FieldGroup,
} from '../model/field-model.js'
import { sectionCopyOf } from '../model/field-copy.js'
import type { ConfigNode } from '../model/schema-tree.js'
import { PolicyField, TOOL_SECTIONS, type ToolSection } from '../model/tool-fields.js'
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
  /** Small uppercase line above the section title. */
  readonly eyebrow: string
  /** Section title. */
  readonly title: string
  /** One sentence under the title saying what this page configures and when it takes effect. */
  readonly subtitle: string
  /** Heading of the left tool rail. */
  readonly railLabel: string
  /** Label of the tool-count stat chip. */
  readonly statTools: string
  /** Label of the enabled-tool stat chip. */
  readonly statEnabled: string
  /** Label of the unsaved-count stat chip. */
  readonly statUnsaved: string
  /** Label of the configurable-field stat chip. */
  readonly statFields: string
  /** The rail's bulk action that stages `enabled = true` for every tool. */
  readonly enableAll: string
  /** The rail's bulk action that stages `enabled = false` for every tool. */
  readonly disableAll: string
  /** Verb in a rail switch's accessible name, e.g. "启用 列出会话". */
  readonly enableVerb: string
  /** Small tag on the plugin-wide group's rail row (it is not a tool). */
  readonly globalTag: string
  /** Note above the fields while the selected tool is switched off. */
  readonly disabledNotice: string
  /** Transient confirmation after a save lands. */
  readonly saved: string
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
  /** Tag beside a tool whose `enabled` leaf reads false. */
  readonly disabledTag: string
  /** Tag beside a field that has a staged value. */
  readonly changed: string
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
  eyebrow: 'CONTROL HUB · 插件配置',
  title: '控制枢纽配置',
  subtitle: '控制 10 个会话工具与 9 个工作区工具是否启用、能查看和操作哪些会话与工作区，以及创建、发送、唤醒、等待会话和创建、排序、删除、归档工作区时的行为。修改后点击保存立即生效，无需重启。',
  railLabel: '工具',
  statTools: '个工具',
  statEnabled: '已启用',
  statUnsaved: '项未保存',
  statFields: '项可配',
  enableAll: '全部启用',
  disableAll: '全部停用',
  enableVerb: '启用',
  globalTag: '全局',
  disabledNotice: '该工具已停用，打开左栏开关并保存后这些设置才会生效。',
  saved: '✓ 已保存',
  summary: '跨会话与工作区工具的策略配置，在插件详情页里编辑。',
  loading: '配置加载中…',
  unavailable: '配置服务不可用',
  readOnly: '当前部署的配置为只读，控件不可编辑。',
  save: '保存',
  saving: '保存中…',
  resetAll: '重置全部',
  resetGroup: '重置本组',
  disabledTag: '已停用',
  changed: '已改',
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

/** Separator between the parts of a numeric hint ("默认 30，范围 1–200"). */
const HINT_PART_SEPARATOR = '，'

/** Joins a numeric range's two ends ("1–200"). */
const RANGE_SEPARATOR = '–'

/** Prefix of the default value in a numeric hint. */
const DEFAULT_VALUE_PREFIX = '默认 '

/** Prefix of the default label in a select hint. */
const DEFAULT_LABEL_PREFIX = '默认：'

/** Wraps the extra hint when a description is present: "<description>（<extra>）". */
const HINT_PARENTHESIS_OPEN = '（'

/** Closes the extra hint wrapped by {@link HINT_PARENTHESIS_OPEN}. */
const HINT_PARENTHESIS_CLOSE = '）'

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

/** The decorative Naiwa companion's mood, derived from what the form is doing. */
export type CompanionMood = 'idle' | 'dirty' | 'saving' | 'saved' | 'locked'

/** The form facts that pick the companion's pose. */
export interface CompanionState {
  /** A save request is crossing the wire. */
  readonly saving: boolean
  /** A save just landed and the confirmation is still showing. */
  readonly saved: boolean
  /** How many staged leaves differ from what is in effect. */
  readonly changed: number
  /** Whether the document accepts writes. */
  readonly editable: boolean
}

/**
 * Pick the companion's pose. The pose is decoration only; every state it
 * mirrors already has its own text or control on the page, so assistive tech
 * can continue to ignore the artwork.
 * @param state - the form's saving, saved, changed and editability facts.
 * @returns the pose key for the current state.
 */
export function companionMood(state: CompanionState): CompanionMood {
  if (state.saving) return 'saving'
  if (!state.editable) return 'locked'
  if (state.changed > 0) return 'dirty'
  if (state.saved) return 'saved'
  return 'idle'
}

/** The hero band's numbers, derived from the current groups and draft. */
export interface ConfigStats {
  /** How many tool groups the page offers (the plugin-wide group is not a tool). */
  readonly tools: number
  /** How many of those tools are currently enabled. */
  readonly enabled: number
  /** How many editable leaves the page shows. */
  readonly fields: number
}

/**
 * Whether a group is one of the nineteen tools (the plugin-wide group is not a tool).
 * @param group - the group to classify.
 * @returns false only for the plugin-wide group.
 */
export function isToolGroup(group: FieldGroup): boolean {
  return group.id !== GLOBAL_GROUP_ID
}

/** One rail section: its id, its Chinese heading and the tool groups it lists. */
export interface ToolSectionView {
  /** The section id: session tools or workspace tools. */
  readonly section: ToolSection
  /** Chinese heading for the segment, from `field-copy.ts`. */
  readonly title: string
  /** The section's tool groups, in page order. */
  readonly groups: readonly FieldGroup[]
}

/**
 * Split the page's tool groups into the rail's two sections.
 *
 * The rail lists the ten session tools and the nine workspace tools as two
 * headed segments, in that order. A group belongs to the section its `section`
 * field names, which `buildFieldGroups` copied from the tool-section table in
 * `tool-fields.ts`; the plugin-wide group is not a tool and appears in neither
 * segment (the rail pins it to its footer).
 *
 * A tool the section table does not know — only possible for a hand-built
 * schema, since the table is typed by `ToolName` — is kept visible under the
 * first section rather than being dropped by the rail.
 *
 * @param groups - the page's groups.
 * @returns the two sections, in display order.
 */
export function toolSections(groups: readonly FieldGroup[]): readonly ToolSectionView[] {
  const unsectioned = groups.filter((group) => isToolGroup(group) && group.section === undefined)
  return TOOL_SECTIONS.map((section, index) => ({
    section,
    title: sectionCopyOf(section).title,
    groups: [
      ...groups.filter((group) => group.section === section),
      ...(index === 0 ? unsectioned : []),
    ],
  }))
}

/**
 * Count the hero band's stats.
 *
 * A tool counts as enabled unless its `enabled` leaf reads false right now —
 * the staged value wins over the value in effect, exactly like the switch the
 * user is looking at. The plugin-wide group has no `enabled` leaf and is not
 * counted as a tool; its leaves still count towards {@link ConfigStats.fields}.
 *
 * @param groups - the groups the page renders.
 * @param draft - staged values keyed by `pathKey`.
 * @returns the three numbers shown in the hero band.
 */
export function configStats(
  groups: readonly FieldGroup[],
  draft: ReadonlyMap<string, unknown>,
): ConfigStats {
  let tools = 0
  let enabled = 0
  let fields = 0
  for (const group of groups) {
    fields += group.fields.length
    if (!isToolGroup(group)) continue
    tools += 1
    if (!groupDisabled(group, draft)) enabled += 1
  }
  return { tools, enabled, fields }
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
 * Whether a field has a staged value waiting to be saved.
 * @param field - the leaf to check.
 * @param draft - staged values keyed by `pathKey`.
 * @returns whether the draft holds an entry for this leaf's path.
 */
export function isFieldStaged(field: FieldDescriptor, draft: ReadonlyMap<string, unknown>): boolean {
  return draft.has(pathKey(field.path))
}

/**
 * Whether a group's tool is currently switched off.
 *
 * A tool group always carries its `enabled` leaf (see `TOOL_POLICY_FIELDS`), and
 * the tag beside the title should follow what the toggle shows: the staged
 * value when the user has flipped it, the value in effect otherwise. The global
 * group has no `enabled` leaf and is never reported as disabled.
 *
 * @param group - the group to inspect.
 * @param draft - staged values keyed by `pathKey`.
 * @returns whether the group's `enabled` leaf reads false right now.
 */
export function groupDisabled(group: FieldGroup, draft: ReadonlyMap<string, unknown>): boolean {
  for (const field of group.fields) {
    if (field.key !== PolicyField.Enabled) continue
    return !toggleValue(stagedValue(field, draft))
  }
  return false
}

/**
 * The `enabled` leaf of a group: the one leaf the rail renders as a switch.
 *
 * The detail panel does not repeat it — the rail switch is the single control
 * for a tool's enabled state — so this lookup is what tells the rail which leaf
 * to stage and what tells the panel which leaf to leave out.
 *
 * @param group - the group to inspect.
 * @returns the leaf whose key is `enabled`, or `undefined` for the plugin-wide group.
 */
export function enabledFieldOf(group: FieldGroup): FieldDescriptor | undefined {
  return group.fields.find((field) => field.key === PolicyField.Enabled)
}

/**
 * Every tool's `enabled` leaf, in page order — the targets of the rail's
 * "全部启用" / "全部停用" bulk actions.
 * @param groups - the groups the page renders.
 * @returns the enabled leaves; the plugin-wide group contributes none.
 */
export function enabledFields(groups: readonly FieldGroup[]): readonly FieldDescriptor[] {
  const fields: FieldDescriptor[] = []
  for (const group of groups) {
    const field = enabledFieldOf(group)
    if (field !== undefined) fields.push(field)
  }
  return fields
}

/**
 * The leaves the detail panel renders for a group: every leaf except the tool's
 * `enabled` leaf, whose single control is the rail switch.
 * @param group - the group to inspect.
 * @returns the group's visible leaves, in page order.
 */
export function detailFieldsOf(group: FieldGroup): readonly FieldDescriptor[] {
  return group.fields.filter((field) => field.key !== PolicyField.Enabled)
}

/**
 * Stage the rail's bulk switch: set (or clear) `enabled` on every tool at once.
 *
 * A leaf already at the requested value is left out of the draft (or dropped
 * from it), so "全部启用" on an almost-enabled set stages exactly the one real
 * change and a second click on the same action stages nothing.
 *
 * @param groups - the groups the page renders.
 * @param draft - the current draft, keyed by `pathKey`.
 * @param enabled - the value to stage for every tool's `enabled` leaf.
 * @returns a new draft.
 */
export function withAllEnabled(
  groups: readonly FieldGroup[],
  draft: ReadonlyMap<string, unknown>,
  enabled: boolean,
): ReadonlyMap<string, unknown> {
  const next = new Map(draft)
  for (const field of enabledFields(groups)) {
    const key = pathKey(field.path)
    if (toggleValue(field.value) === enabled) next.delete(key)
    else next.set(key, enabled)
  }
  return next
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
 * The one line of help under a field's label: what it does, plus its default
 * and (for numbers) the accepted range.
 *
 * What "default" means depends on the control because the schema keeps it in
 * different places: a number carries its default in the schema, while a select
 * only becomes readable once its default value is matched to the Chinese label
 * of the option it names. Booleans, text and string lists have nothing useful
 * to add beyond the description, so they only ever show the description.
 *
 * The two parts are joined as `description（extra）`; with only one of them
 * that one is returned as is, and with neither the hint is absent so the page
 * can omit the line.
 *
 * @param field - the leaf the hint describes.
 * @returns the hint text, or `undefined` when the field has neither a
 * description nor any default/range information to show.
 */
export function fieldHint(field: FieldDescriptor): string | undefined {
  const description = nonEmptyText(field.description)
  const extra = hintExtra(field)
  if (description === undefined) return extra
  if (extra === undefined) return description
  return `${description}${HINT_PARENTHESIS_OPEN}${extra}${HINT_PARENTHESIS_CLOSE}`
}

/**
 * The extra "default / range" part of a hint, when the control has one.
 * @param field - the leaf the hint describes.
 * @returns the extra text, or `undefined` for controls with nothing to add.
 */
function hintExtra(field: FieldDescriptor): string | undefined {
  if (field.kind === FieldControlKind.Number) return numberHint(field)
  if (field.kind === FieldControlKind.Select) return selectHint(field)
  return undefined
}

/**
 * The default and range part of a number field's hint.
 * @param field - the number leaf.
 * @returns `默认 <default>，范围 <min>–<max>` (either part omitted when the
 * schema did not supply it), or `undefined` when neither is available.
 */
function numberHint(field: FieldDescriptor): string | undefined {
  const parts: string[] = []
  const fallback = numericText(field.defaultValue)
  if (fallback !== '') parts.push(`${DEFAULT_VALUE_PREFIX}${fallback}`)
  if (field.min !== undefined && field.max !== undefined) {
    parts.push(`范围 ${field.min}${RANGE_SEPARATOR}${field.max}`)
  }
  return parts.length === 0 ? undefined : parts.join(HINT_PART_SEPARATOR)
}

/**
 * The default part of a select field's hint, naming the option the default
 * value stands for.
 * @param field - the select leaf.
 * @returns `默认：<option label>`, or `undefined` when no option carries the
 * default value (for example a default the schema never offered).
 */
function selectHint(field: FieldDescriptor): string | undefined {
  for (const option of field.options ?? []) {
    if (option.value === field.defaultValue) return `${DEFAULT_LABEL_PREFIX}${option.label}`
  }
  return undefined
}

/**
 * Treat an empty description as absent so a drifted empty string cannot make
 * the hint read as a blank line before its parenthesised extra.
 * @param text - a description or `undefined`.
 * @returns the text, or `undefined` when it is absent or empty.
 */
function nonEmptyText(text: string | undefined): string | undefined {
  return text === undefined || text === '' ? undefined : text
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
