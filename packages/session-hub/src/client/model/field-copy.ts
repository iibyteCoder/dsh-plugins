/**
 * The Chinese display copy of the configuration page.
 *
 * The Host schema is the single source of truth for structure — defaults,
 * bounds, closed value sets — but it carries no titles and no description for
 * most leaves, and its identifiers are English code keys (`allowTitle`,
 * `timeoutMaxMs`). A form built straight from it is technically complete and
 * practically unreadable: the user cannot tell what `whenRunning` changes or
 * which of two similarly named limits applies where. This module is the one
 * place that answers "what is this called, and what does it do?" for the
 * groups, the fields and the closed value sets; `field-model.ts` consults it
 * and falls back to the schema (humanized label, schema description, option
 * label) for anything it has no copy for.
 *
 * ## How the copy is addressed
 *
 * - a **group** is looked up by its group id — a `ToolName` value for the ten
 *   tool groups, {@link GLOBAL_GROUP_ID} for the plugin-wide one;
 * - a **field** is looked up by its path from the namespace root:
 *   `tools.<tool>.<key>` uses the policy field copy, anything else uses the
 *   dotted path (`ownership.record`) in {@link GLOBAL_FIELD_COPY};
 * - an **option** is looked up by field key and raw config value, because the
 *   same raw string can mean different things in different fields (`all` is a
 *   scope, a status filter and nothing else).
 *
 * The tables are keyed with the plugin's own vocabularies (`ToolName`, the
 * config enums, `PolicyField`) rather than restated string literals, so a
 * renamed option value or field key breaks `pnpm check` here instead of
 * silently dropping the translation. Runtime lookups take plain `string`s and
 * return `undefined` for an unknown key, which is what lets the field model
 * fall back rather than guess.
 */
import {
  ConfirmPolicy,
  CreateTaskPolicy,
  CreateWorkspacePolicy,
  PermissionScope,
  PermissionTargets,
  StatusFilter,
  ToolName,
  WakeDelivery,
} from '../../shared/enums.js'
import { PolicyField, TOOLS_SECTION_KEY, type PolicyFieldKey } from './tool-fields.js'

/** Display copy of one field: what it is called and what it does. */
export interface FieldCopy {
  /** Short Chinese label shown beside the control. */
  readonly label: string
  /** One sentence saying what the field changes. */
  readonly description: string
}

/** Display copy of one group: what the tool is and what it does. */
export interface GroupCopy {
  /** Chinese group title, e.g. "列出会话". */
  readonly title: string
  /** One sentence saying what the group's tool does. */
  readonly description: string
}

/**
 * Group id of the plugin-wide fields (`ownership`, `permission`, `filters`).
 *
 * The id is defined next to the copy it addresses so the lookup and the group
 * builder cannot disagree on which group "general" names; `field-model.ts`
 * re-exports it, so existing importers keep importing it from there.
 */
export const GLOBAL_GROUP_ID = 'general'

/** Copy of the ten tool groups, keyed by the tool name the schema uses. */
export const TOOL_GROUP_COPY: Readonly<Record<ToolName, GroupCopy>> = {
  [ToolName.SessionList]: {
    title: '列出会话',
    description: '列出会话，可按工作区、目录、标题、状态筛选，支持分页。',
  },
  [ToolName.SessionGet]: {
    title: '查看会话',
    description: '查看一个会话的元数据与最近消息。',
  },
  [ToolName.SessionSearch]: {
    title: '搜索会话',
    description: '按关键词搜索历史会话（需要部署开启会话索引）。',
  },
  [ToolName.SessionCreate]: {
    title: '创建会话',
    description: '创建会话并投递初始任务，让它开始工作。',
  },
  [ToolName.SessionUpdate]: {
    title: '修改会话',
    description: '修改会话的标题、模型、权限预设或所属工作区。',
  },
  [ToolName.SessionClose]: {
    title: '归档会话',
    description: '归档会话并停止它的活动，可用 session_open 恢复。',
  },
  [ToolName.SessionOpen]: {
    title: '恢复会话',
    description: '把已归档的会话恢复到可用状态。',
  },
  [ToolName.SessionSend]: {
    title: '发送消息',
    description: '向会话投递消息，不主动唤醒它。',
  },
  [ToolName.SessionWake]: {
    title: '唤醒会话',
    description: '让会话处理消息：空闲时启动，运行中按策略插话或排队。',
  },
  [ToolName.SessionWait]: {
    title: '等待会话',
    description: '等待会话空闲，并可带回它的最新回复。',
  },
}

/** Copy of the plugin-wide group, addressed by {@link GLOBAL_GROUP_ID}. */
export const GENERAL_GROUP_COPY: GroupCopy = {
  title: '全局设置',
  description: '会话归属、权限继承和过滤器，对所有会话工具生效。',
}

/** Copy of the eighteen tool policy fields, keyed by the field name. */
export const POLICY_FIELD_COPY: Readonly<Record<PolicyFieldKey, FieldCopy>> = {
  [PolicyField.Enabled]: {
    label: '启用工具',
    description: '关闭后模型看不到这个工具，也不会调用它。',
  },
  [PolicyField.Scope]: {
    label: '可见范围',
    description: '能读到哪些会话：全部、当前工作区内，或仅自己创建的。',
  },
  [PolicyField.Targets]: {
    label: '可操作对象',
    description: '能对哪些会话执行操作：仅自己创建的，或任意会话。',
  },
  [PolicyField.Confirm]: {
    label: '确认策略',
    description: '何时要求调用方传入 confirm: true：从不、只对非自己创建的会话、或总是。',
  },
  [PolicyField.AllowSelf]: {
    label: '允许操作自己',
    description: '是否允许会话对自己执行这个工具（例如修改或关闭自己）。',
  },
  [PolicyField.AllowArchived]: {
    label: '允许操作已归档会话',
    description: '是否允许对已归档的会话发送消息或唤醒它。',
  },
  [PolicyField.Attribution]: {
    label: '记录归属',
    description: '在消息正文前标注发送方（「Agent <会话> 发来消息」）；关闭则只保留来源记录、不加前缀。',
  },
  [PolicyField.WhenRunning]: {
    label: '运行中处理',
    description: '目标会话正在运行时：插话（在下一步边界）或排队（作为后续回合）。',
  },
  [PolicyField.Task]: {
    label: '初始任务',
    description: '创建会话时 message 是否必填：必填则立即启动，可选则只创建不启动。',
  },
  [PolicyField.Workspace]: {
    label: '可创建位置',
    description: '新会话可以创建到哪里：任意位置、仅当前工作区，或 filters.allowWorkspaces 白名单内。',
  },
  [PolicyField.AllowTitle]: {
    label: '允许设置标题',
    description: '是否允许创建时用 title 设置会话标题。',
  },
  [PolicyField.AllowModel]: {
    label: '允许指定模型',
    description: '是否允许创建时用 model / provider / reasoning_effort 选择模型。',
  },
  [PolicyField.Limit]: {
    label: '返回条数',
    description: '单次返回的最大条数：session_list 是每页条数，session_search 是命中上限。',
  },
  [PolicyField.Recent]: {
    label: '最近消息条数',
    description: 'session_get 返回最近多少条消息。',
  },
  [PolicyField.Status]: {
    label: '默认状态过滤',
    description: 'session_list 默认只列出哪种状态的会话。',
  },
  [PolicyField.TimeoutMaxMs]: {
    label: '最长等待（毫秒）',
    description: 'session_wait 一次最多等待多久，同时也是 timeout_ms 参数的上限。',
  },
  [PolicyField.Reply]: {
    label: '带回回复',
    description: 'session_wait 是否带回会话的最新回复文本。',
  },
  [PolicyField.ReplyMaxChars]: {
    label: '回复最大字符数',
    description: '带回的回复最多保留多少个字符。',
  },
}

/**
 * Copy of the plugin-wide fields, keyed by the full dotted path.
 *
 * The paths are the schema's own nesting (`ownership.record`,
 * `filters.allowSessions`, …), so a lookup for any other shape cannot match a
 * policy field by accident.
 */
export const GLOBAL_FIELD_COPY: Readonly<Record<string, FieldCopy>> = {
  'ownership.record': {
    label: '记录归属',
    description: '本插件创建的会话写入归属索引，用于判断哪些会话是「自己创建的」。',
  },
  'permission.inherit': {
    label: '继承创建者权限',
    description: '新建会话默认继承创建者的权限预设（沙箱模式 + 审批策略）。',
  },
  'permission.defaultPreset': {
    label: '默认权限预设',
    description: '无法继承时使用的预设名；留空表示不干预，交给 DSH 的全局默认。',
  },
  'filters.allowWorkspaces': {
    label: '工作区白名单',
    description: '只允许这些工作区内的会话（按 id、标题或路径匹配）；留空表示不限制。',
  },
  'filters.denyWorkspaces': {
    label: '工作区黑名单',
    description: '排除这些工作区内的会话。',
  },
  'filters.allowSessions': {
    label: '会话白名单',
    description: '只允许这些会话 id；留空表示不限制。',
  },
  'filters.denySessions': {
    label: '会话黑名单',
    description: '排除这些会话 id。',
  },
}

/**
 * Chinese labels of the seven closed value sets, keyed by field then by raw
 * config value.
 *
 * Only the select fields have entries; a field without an entry (or a value
 * without a label) keeps the schema's own option label in the field model.
 * The keys are built from the config enums, so a new member added to e.g.
 * `StatusFilter` fails `pnpm check` until its label is added here.
 */
export const OPTION_COPY: Readonly<
  Partial<Record<PolicyFieldKey, Readonly<Record<string, string>>>>
> = {
  [PolicyField.Scope]: {
    [PermissionScope.All]: '全部会话',
    [PermissionScope.Workspace]: '当前工作区',
    [PermissionScope.Owned]: '仅自己创建的',
  },
  [PolicyField.Targets]: {
    [PermissionTargets.Owned]: '仅自己创建的',
    [PermissionTargets.Any]: '任意会话',
  },
  [PolicyField.Confirm]: {
    [ConfirmPolicy.Never]: '从不',
    [ConfirmPolicy.NonOwned]: '非自己创建的才确认',
    [ConfirmPolicy.Always]: '总是确认',
  },
  [PolicyField.WhenRunning]: {
    [WakeDelivery.Steer]: '插话（下一步边界）',
    [WakeDelivery.Queue]: '排队（后续回合）',
  },
  [PolicyField.Task]: {
    [CreateTaskPolicy.Required]: '必填（立即启动）',
    [CreateTaskPolicy.Optional]: '可选（不填不启动）',
  },
  [PolicyField.Workspace]: {
    [CreateWorkspacePolicy.Any]: '任意位置',
    [CreateWorkspacePolicy.Same]: '仅当前工作区',
    [CreateWorkspacePolicy.Allowlist]: '白名单内',
  },
  [PolicyField.Status]: {
    [StatusFilter.All]: '全部',
    [StatusFilter.Running]: '运行中',
    [StatusFilter.Idle]: '空闲',
    [StatusFilter.Blank]: '空白（从未运行）',
    [StatusFilter.Archived]: '已归档',
  },
}

/** Number of path segments in a `tools.<tool>.<field>` policy field path. */
const POLICY_FIELD_PATH_LENGTH = 3

/** Joins a global field's path segments into its {@link GLOBAL_FIELD_COPY} key. */
const GLOBAL_PATH_SEPARATOR = '.'

/**
 * The copy of one group.
 * @param groupId - the group id: a tool name, or {@link GLOBAL_GROUP_ID}.
 * @returns the group's copy, or `undefined` when the page has none for it
 * (an unknown future tool keeps its humanized title and no description).
 */
export function groupCopyOf(groupId: string): GroupCopy | undefined {
  if (groupId === GLOBAL_GROUP_ID) return GENERAL_GROUP_COPY
  if (!Object.hasOwn(TOOL_GROUP_COPY, groupId)) return undefined
  return TOOL_GROUP_COPY[groupId as ToolName]
}

/**
 * The copy of one field, addressed by its path from the namespace root.
 *
 * A policy field is recognised by the `tools.<tool>.<key>` shape and looked up
 * by its key; every other path is looked up in {@link GLOBAL_FIELD_COPY} by
 * its dotted spelling. A path that matches neither — a schema field added
 * without copy — yields `undefined`, and the field model falls back to the
 * schema's own label and description.
 *
 * @param path - the leaf's path from the namespace section root.
 * @returns the field's copy, or `undefined` when there is none.
 */
export function fieldCopyOf(path: readonly string[]): FieldCopy | undefined {
  if (path.length === POLICY_FIELD_PATH_LENGTH && path[0] === TOOLS_SECTION_KEY) {
    const key = path[2]
    if (key !== undefined && Object.hasOwn(POLICY_FIELD_COPY, key)) {
      return POLICY_FIELD_COPY[key as PolicyFieldKey]
    }
    return undefined
  }
  return GLOBAL_FIELD_COPY[path.join(GLOBAL_PATH_SEPARATOR)]
}

/**
 * The Chinese label of one closed value.
 * @param fieldKey - the field's own key (e.g. `scope`, `status`).
 * @param value - the raw config value (e.g. `all`, `non-owned`).
 * @returns the Chinese label, or `undefined` when the field or value has no
 * copy and the caller should keep the schema's label.
 */
export function optionCopyOf(fieldKey: string, value: string): string | undefined {
  if (!Object.hasOwn(OPTION_COPY, fieldKey)) return undefined
  const table = OPTION_COPY[fieldKey as PolicyFieldKey]
  if (table === undefined || !Object.hasOwn(table, value)) return undefined
  return table[value]
}
