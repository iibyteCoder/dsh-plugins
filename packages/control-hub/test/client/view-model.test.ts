/**
 * Tests for the section's view model: the copy, the frame, the draft counters,
 * the field hints, and the value conversions between a schema field and its
 * control.
 *
 * These are the parts of the UI that can be wrong without a browser: an
 * off-by-one in a list edit, a select writing `'30'` where the schema wants the
 * number `30`, a dirty marker that counts a field the user staged back to its
 * default, a hint whose default/range is missing or worded wrong, or a save
 * notice that tells the user the draft is wrong when it is only stale. The
 * components above this module only place what it returns.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

import { pathKey } from '../../src/client/model/draft.js'
import {
  FieldControlKind,
  GLOBAL_GROUP_ID,
  type FieldDescriptor,
  type FieldGroup,
} from '../../src/client/model/field-model.js'
import { TOOL_SECTION_COPY, sectionCopyOf } from '../../src/client/model/field-copy.js'
import { TOOL_SECTIONS, ToolSection } from '../../src/client/model/tool-fields.js'
import { normalizeSchemaNode, type ConfigEnumOption } from '../../src/client/model/schema-tree.js'
import { ToolName } from '../../src/shared/enums.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  SettingsStatus,
  type SettingsSnapshot,
} from '../../src/client/transport/settings.js'
import { CONFIG_CLASS, CONFIG_STYLESHEET } from '../../src/client/ui/styles.js'
import {
  CONFIG_COPY,
  ConfigFrame,
  changeCount,
  companionMood,
  configFrame,
  configStats,
  detailFieldsOf,
  enabledFieldOf,
  enabledFields,
  fieldHint,
  fieldsFor,
  groupChangeLabel,
  groupDisabled,
  isFieldStaged,
  isToolGroup,
  leavesOf,
  listAppended,
  listRows,
  listWith,
  listWithout,
  numericText,
  numericValue,
  saveNotice,
  selectValue,
  stagedValue,
  textValue,
  toggleValue,
  toolSections,
  withAllEnabled,
  withoutGroup,
} from '../../src/client/ui/view-model.js'
import { mockConfigSchema } from './fixture.js'

/**
 * A served snapshot with one value tree.
 * @param value - the value in effect.
 * @returns the snapshot.
 */
function snapshotOf(value: unknown): SettingsSnapshot {
  return {
    status: SettingsStatus.Ready,
    value,
    base: {},
    user: {},
    revision: 3,
    writable: true,
  }
}

/**
 * A toggle leaf.
 * @param path - the leaf's path.
 * @param value - the value in effect.
 * @returns the descriptor.
 */
function toggleField(path: readonly string[], value: boolean): FieldDescriptor {
  return {
    path,
    key: path[path.length - 1] ?? '',
    label: path.join(' '),
    kind: FieldControlKind.Toggle,
    value,
    defaultValue: !value,
  }
}

/**
 * A select leaf.
 * @param path - the leaf's path.
 * @param value - the value in effect.
 * @param options - the closed value set.
 * @returns the descriptor.
 */
function selectField(
  path: readonly string[],
  value: unknown,
  options: readonly ConfigEnumOption[],
): FieldDescriptor {
  return {
    path,
    key: path[path.length - 1] ?? '',
    label: path.join(' '),
    kind: FieldControlKind.Select,
    value,
    defaultValue: undefined,
    options,
  }
}

/**
 * A number leaf for hint tests.
 * @param overrides - parts to change from the default `30`; a value left out is absent.
 * @returns the descriptor.
 */
function numberLeaf(overrides: Readonly<{
  value?: unknown
  defaultValue?: unknown
  description?: string
  min?: number
  max?: number
}>): FieldDescriptor {
  return {
    path: ['tools', 'session_list', 'limit'],
    key: 'limit',
    label: '返回条数',
    kind: FieldControlKind.Number,
    value: 'value' in overrides ? overrides.value : 30,
    defaultValue: 'defaultValue' in overrides ? overrides.defaultValue : 30,
    ...(overrides.description === undefined ? {} : { description: overrides.description }),
    ...(overrides.min === undefined ? {} : { min: overrides.min }),
    ...(overrides.max === undefined ? {} : { max: overrides.max }),
  }
}

/**
 * The same leaf without a description, for the "only extra info" cases.
 * @param field - the descriptor to copy.
 * @returns a copy that has no `description` property.
 */
function withoutDescription(field: FieldDescriptor): FieldDescriptor {
  return {
    path: field.path,
    key: field.key,
    label: field.label,
    kind: field.kind,
    value: field.value,
    defaultValue: field.defaultValue,
    ...(field.options === undefined ? {} : { options: field.options }),
    ...(field.min === undefined ? {} : { min: field.min }),
    ...(field.max === undefined ? {} : { max: field.max }),
  }
}

describe('control value conversions', () => {
  test('text renders undefined and null as empty and everything else as text', () => {
    assert.equal(textValue(undefined), '')
    assert.equal(textValue(null), '')
    assert.equal(textValue('all'), 'all')
    assert.equal(textValue(30), '30')
    assert.equal(textValue(false), 'false')
  })

  test('a number input only shows a finite number', () => {
    assert.equal(numericText(30), '30')
    assert.equal(numericText(-2.5), '-2.5')
    assert.equal(numericText('30'), '')
    assert.equal(numericText(Number.NaN), '')
    assert.equal(numericText(undefined), '')
  })

  test('a half-typed or unparseable number reports nothing', () => {
    assert.equal(numericValue('30'), 30)
    assert.equal(numericValue('-2.5'), -2.5)
    assert.equal(numericValue(''), undefined)
    assert.equal(numericValue('   '), undefined)
    assert.equal(numericValue('1.'), 1)
    assert.equal(numericValue('abc'), undefined)
  })

  test('a select reports the option value, so a numeric set stays numeric', () => {
    const numbers: readonly ConfigEnumOption[] = [
      { value: 30, label: 'Thirty' },
      { value: 60, label: 'Sixty' },
    ]
    const field = selectField(['limit'], 30, numbers)

    assert.equal(selectValue(field, '60'), 60)
    assert.equal(selectValue(selectField(['status'], 'all', [{ value: 'all', label: 'All' }]), 'all'), 'all')
    assert.equal(selectValue(field, 'unknown'), 'unknown')
  })

  test('a toggle is on only for a stored true', () => {
    assert.equal(toggleValue(true), true)
    assert.equal(toggleValue('true'), false)
    assert.equal(toggleValue(1), false)
    assert.equal(toggleValue(undefined), false)
  })

  test('a string list reads arrays only, and renders every scalar as text', () => {
    assert.deepEqual(listRows(['a', 1, null]), ['a', '1', ''])
    assert.deepEqual(listRows(undefined), [])
    assert.deepEqual(listRows('a'), [])
    assert.deepEqual(listRows({ 0: 'a' }), [])
  })

  test('list edits replace, remove, and append by index', () => {
    const rows = ['a', 'b', 'c']

    assert.deepEqual(listWith(rows, 1, 'B'), ['a', 'B', 'c'])
    assert.equal(listWith(rows, 3, 'd'), rows)
    assert.equal(listWith(rows, -1, 'z'), rows)

    assert.deepEqual(listWithout(rows, 0), ['b', 'c'])
    assert.equal(listWithout(rows, 3), rows)
    assert.equal(listWithout(rows, -1), rows)

    assert.deepEqual(listAppended(rows), ['a', 'b', 'c', ''])
  })
})

describe('hero stats', () => {
  test('count the tool groups, their enabled tools and the rendered leaves', () => {
    const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))
    const stats = configStats(groups, new Map())

    assert.equal(stats.tools, 19)
    assert.equal(stats.enabled, 19)
    assert.equal(stats.fields, 65)
  })

  test('a staged enabled=false counts the tool as off, before it is saved', () => {
    const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))
    const staged = new Map<string, unknown>([[pathKey(['tools', 'session_list', 'enabled']), false]])
    const stats = configStats(groups, staged)

    assert.equal(stats.tools, 19)
    assert.equal(stats.enabled, 18)
    assert.equal(stats.fields, 65)
  })

  test('the plugin-wide group is not a tool, but its leaves still count as fields', () => {
    const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))
    const general = groups.find((group) => group.id === GLOBAL_GROUP_ID)

    assert.ok(general !== undefined)
    assert.equal(general.fields.length, 7)
    assert.equal(configStats([general], new Map()).tools, 0)
    assert.equal(configStats([general], new Map()).fields, 7)
  })
})

describe('rail switches', () => {
  const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))

  test('a tool group carries its enabled leaf; the plugin-wide group has none', () => {
    const list = groups.find((group) => group.id === 'session_list')
    const general = groups.find((group) => group.id === GLOBAL_GROUP_ID)

    assert.ok(list !== undefined && general !== undefined)
    const enabled = enabledFieldOf(list)
    assert.ok(enabled !== undefined)
    assert.equal(enabled.key, 'enabled')
    assert.deepEqual(enabled.path, ['tools', 'session_list', 'enabled'])
    assert.equal(enabledFieldOf(general), undefined)
  })

  test('every tool has exactly one enabled leaf, and only tools are tools', () => {
    const fields = enabledFields(groups)

    assert.equal(fields.length, 19)
    assert.equal(fields.every((field) => field.key === 'enabled'), true)
    assert.equal(new Set(fields.map((field) => field.path[1])).size, 19)
    assert.equal(groups.filter(isToolGroup).length, 19)
    assert.equal(groups.filter((group) => !isToolGroup(group)).length, 1)
  })

  test('the detail panel leaves the enabled leaf out; the global group keeps every leaf', () => {
    const list = groups.find((group) => group.id === 'session_list')
    const general = groups.find((group) => group.id === GLOBAL_GROUP_ID)

    assert.ok(list !== undefined && general !== undefined)
    const shown = detailFieldsOf(list)
    assert.equal(shown.length, list.fields.length - 1)
    assert.equal(shown.some((field) => field.key === 'enabled'), false)
    assert.deepEqual(detailFieldsOf(general).map((field) => field.key), general.fields.map((field) => field.key))
  })

  test('全部停用 stages all nineteen switches; 全部启用 clears them again', () => {
    const off = withAllEnabled(groups, new Map(), false)

    assert.equal(off.size, 19)
    assert.equal(changeCount(leavesOf(groups), off), 19)

    const back = withAllEnabled(groups, off, true)
    assert.equal(back.size, 0)
    assert.equal(changeCount(leavesOf(groups), back), 0)
  })

  test('全部启用 stages only the tools that are actually off', () => {
    const oneOff = snapshotOf({ tools: { session_search: { enabled: false } } })
    const withOneOff = fieldsFor(normalizeSchemaNode(mockConfigSchema()), oneOff)
    const draft = withAllEnabled(withOneOff, new Map(), true)

    assert.equal(draft.size, 1)
    assert.equal(draft.get(pathKey(['tools', 'session_search', 'enabled'])), true)
    assert.equal(changeCount(leavesOf(withOneOff), draft), 1)
  })
})

describe('section copy', () => {
  test('a group badge appears only once that group is edited', () => {
    assert.equal(groupChangeLabel(0), undefined)
    assert.equal(groupChangeLabel(2), '已改 2 项')
  })

  test('a landed save says nothing, and each failure says what happened', () => {
    assert.equal(saveNotice({ kind: SaveOutcomeKind.Applied }), undefined)
    assert.equal(saveNotice({ kind: SaveOutcomeKind.Conflict }), '配置已被其它地方修改，请重新加载')
    assert.equal(
      saveNotice({ kind: SaveOutcomeKind.Rejected, message: 'limit must be 1..200' }),
      `Host 拒绝了这次保存：limit must be 1..200`,
    )
    assert.equal(
      saveNotice({ kind: SaveOutcomeKind.TransportFailed, message: 'socket closed' }),
      `保存请求失败：socket closed`,
    )
    assert.equal(saveNotice({ kind: SaveOutcomeKind.Rejected }), `Host 拒绝了这次保存${CONFIG_COPY.noReason}`)
    assert.equal(saveNotice({ kind: SaveOutcomeKind.TransportFailed }), `保存请求失败${CONFIG_COPY.noReason}`)
  })

  test('the copy the card specified is the copy the page renders', () => {
    assert.equal(CONFIG_COPY.loading, '配置加载中…')
    assert.equal(CONFIG_COPY.unavailable, '配置服务不可用')
    assert.equal(CONFIG_COPY.title, '控制枢纽配置')
    assert.equal(CONFIG_COPY.eyebrow, 'CONTROL HUB · 插件配置')
    assert.equal(CONFIG_COPY.railLabel, '工具')
    assert.equal(CONFIG_COPY.statTools, '个工具')
    assert.equal(CONFIG_COPY.statEnabled, '已启用')
    assert.equal(CONFIG_COPY.statUnsaved, '项未保存')
    assert.equal(CONFIG_COPY.statFields, '项可配')
    assert.equal(CONFIG_COPY.enableAll, '全部启用')
    assert.equal(CONFIG_COPY.disableAll, '全部停用')
    assert.equal(CONFIG_COPY.enableVerb, '启用')
    assert.equal(CONFIG_COPY.globalTag, '全局')
    assert.equal(CONFIG_COPY.disabledNotice, '该工具已停用，打开左栏开关并保存后这些设置才会生效。')
    assert.equal(CONFIG_COPY.saved, '✓ 已保存')
    assert.equal(CONFIG_COPY.save, '保存')
    assert.equal(CONFIG_COPY.resetAll, '重置全部')
    assert.equal(CONFIG_COPY.resetGroup, '重置本组')
    assert.equal(CONFIG_COPY.changed, '已改')
    assert.equal(CONFIG_COPY.disabledTag, '已停用')
  })

  test('the subtitle says what the page configures and that saving is immediate', () => {
    assert.equal(
      CONFIG_COPY.subtitle,
      '控制 10 个会话工具与 9 个工作区工具是否启用、能查看和操作哪些会话与工作区，以及创建、发送、唤醒、等待会话和创建、排序、删除、归档工作区时的行为。修改后点击保存立即生效，无需重启。',
    )
    assert.match(CONFIG_COPY.subtitle, /10 个会话工具/)
    assert.match(CONFIG_COPY.subtitle, /9 个工作区工具/)
    assert.match(CONFIG_COPY.subtitle, /修改后点击保存立即生效，无需重启/)
  })

  test('keeps Naiwa out of the configuration copy: it is decoration only', () => {
    assert.equal(Object.values(CONFIG_COPY).some((value) => value.includes('奶蛙')), false)
  })
})

describe('section frame', () => {
  test('an unanswered form loads, and a namespace the Host cannot serve says so', () => {
    assert.equal(configFrame(SettingsAvailability.Pending), ConfigFrame.Loading)
    assert.equal(configFrame(SettingsAvailability.Unavailable), ConfigFrame.Unavailable)
  })

  test('an editable form and a read-only one both render the form', () => {
    assert.equal(configFrame(SettingsAvailability.Editable), ConfigFrame.Form)
    assert.equal(configFrame(SettingsAvailability.ReadOnly), ConfigFrame.Form)
  })
})

describe('decorative companion state', () => {
  test('an editable form idles when clean, turns curious on edits and celebrates a save', () => {
    const base = { saving: false, saved: false, changed: 0, editable: true }

    assert.equal(companionMood(base), 'idle')
    assert.equal(companionMood({ ...base, changed: 2 }), 'dirty')
    assert.equal(companionMood({ ...base, saved: true }), 'saved')
  })

  test('a save in flight, a read-only form and a lingering saved flash yield to the newer state', () => {
    const base = { saving: false, saved: false, changed: 0, editable: true }

    assert.equal(companionMood({ ...base, saving: true, changed: 2 }), 'saving')
    assert.equal(companionMood({ ...base, editable: false, changed: 1 }), 'locked')
    assert.equal(companionMood({ ...base, saved: true, changed: 1 }), 'dirty')
  })
})

describe('field hint', () => {
  test('a number hint joins its description to the default and range', () => {
    const field = numberLeaf({ description: '单次返回的最大条数。', min: 1, max: 200 })

    assert.equal(fieldHint(field), '单次返回的最大条数。（默认 30，范围 1–200）')
  })

  test('a bounded number without a description still shows default and range', () => {
    const field = numberLeaf({ value: 120000, defaultValue: 120000, min: 1000, max: 600000 })

    assert.equal(fieldHint(field), '默认 120000，范围 1000–600000')
  })

  test('a number without bounds shows only its default', () => {
    assert.equal(
      fieldHint(numberLeaf({ description: '最大条数。' })),
      '最大条数。（默认 30）',
    )
  })

  test('a one-sided bound adds no half range', () => {
    assert.equal(fieldHint(numberLeaf({ min: 1 })), '默认 30')
    assert.equal(fieldHint(numberLeaf({ max: 200 })), '默认 30')
  })

  test('a number with neither default nor range yields no hint', () => {
    assert.equal(fieldHint(numberLeaf({ defaultValue: undefined })), undefined)
  })

  test('a select hint names the Chinese label of its default option', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'scope'],
      key: 'scope',
      label: '可见范围',
      kind: FieldControlKind.Select,
      value: 'all',
      defaultValue: 'all',
      description: '能读到哪些会话：全部、当前工作区内，或仅自己创建的。',
      options: [
        { value: 'all', label: '全部会话' },
        { value: 'workspace', label: '当前工作区' },
        { value: 'owned', label: '仅自己创建的' },
      ],
    }

    assert.equal(
      fieldHint(field),
      '能读到哪些会话：全部、当前工作区内，或仅自己创建的。（默认：全部会话）',
    )
  })

  test('a select without a description still shows its default label', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'scope'],
      key: 'scope',
      label: '可见范围',
      kind: FieldControlKind.Select,
      value: 'all',
      defaultValue: 'all',
      options: [{ value: 'all', label: '全部会话' }],
    }

    assert.equal(fieldHint(field), '默认：全部会话')
  })

  test('a select default matches by typed value, so a numeric set keeps its option label', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'limit'],
      key: 'limit',
      label: '返回条数',
      kind: FieldControlKind.Select,
      value: 30,
      defaultValue: 30,
      options: [
        { value: 30, label: '三十' },
        { value: 60, label: '六十' },
      ],
    }

    assert.equal(fieldHint(field), '默认：三十')
  })

  test('a select whose default names no option gets no default hint', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'scope'],
      key: 'scope',
      label: '可见范围',
      kind: FieldControlKind.Select,
      value: 'gone',
      defaultValue: 'gone',
      description: '说明。',
      options: [{ value: 'all', label: '全部会话' }],
    }

    assert.equal(fieldHint(field), '说明。')
    assert.equal(fieldHint(withoutDescription(field)), undefined)
  })

  test('a boolean adds nothing beyond its description', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'enabled'],
      key: 'enabled',
      label: '启用工具',
      kind: FieldControlKind.Toggle,
      value: true,
      defaultValue: true,
      description: '关闭后模型看不到这个工具，也不会调用它。',
    }

    assert.equal(fieldHint(field), '关闭后模型看不到这个工具，也不会调用它。')
    assert.equal(fieldHint(withoutDescription(field)), undefined)
  })

  test('text and string-list fields add nothing beyond their description', () => {
    for (const kind of [FieldControlKind.Text, FieldControlKind.StringList]) {
      const field: FieldDescriptor = {
        path: ['permission', 'defaultPreset'],
        key: 'defaultPreset',
        label: '默认权限预设',
        kind,
        value: '',
        defaultValue: '',
        description: '无法继承时使用的预设名。',
      }
      assert.equal(fieldHint(field), '无法继承时使用的预设名。')
      assert.equal(fieldHint(withoutDescription(field)), undefined)
    }
  })

  test('an empty description is treated as absent', () => {
    const field: FieldDescriptor = {
      path: ['tools', 'session_list', 'scope'],
      key: 'scope',
      label: '可见范围',
      kind: FieldControlKind.Select,
      value: 'all',
      defaultValue: 'all',
      description: '',
      options: [{ value: 'all', label: '全部会话' }],
    }

    assert.equal(fieldHint(field), '默认：全部会话')
  })

  test('every real field carries a non-empty hint', () => {
    const schema = normalizeSchemaNode(mockConfigSchema())
    const groups = fieldsFor(schema, snapshotOf({}))
    const hints = leavesOf(groups).map((field) => fieldHint(field))

    assert.equal(hints.length, 65)
    for (const hint of hints) {
      assert.ok(hint !== undefined && hint.length > 0)
    }
    const list = groups.find((group) => group.id === 'session_list')
    const limit = list?.fields.find((field) => field.key === 'limit')
    assert.ok(limit !== undefined)
    assert.equal(
      fieldHint(limit),
      '单次返回的最大条数：session_list 是每页条数，session_search 是命中上限。（默认 30，范围 1–200）',
    )
  })
})

describe('group state markers', () => {
  /**
   * A one-field tool group for the marker tests.
   * @param value - the value of its `enabled` leaf.
   * @returns the group.
   */
  function enabledGroup(value: boolean): FieldGroup {
    return {
      id: 'session_list',
      title: '列出会话',
      description: '列出会话。',
      fields: [
        {
          path: ['tools', 'session_list', 'enabled'],
          key: 'enabled',
          label: '启用工具',
          kind: FieldControlKind.Toggle,
          value,
          defaultValue: true,
        },
      ],
    }
  }

  test('a tool group reads as disabled when its enabled leaf is false, staged or in effect', () => {
    const enabledKey = pathKey(['tools', 'session_list', 'enabled'])

    assert.equal(groupDisabled(enabledGroup(true), new Map()), false)
    assert.equal(groupDisabled(enabledGroup(true), new Map([[enabledKey, false]])), true)
    assert.equal(groupDisabled(enabledGroup(false), new Map()), true)
    assert.equal(groupDisabled(enabledGroup(false), new Map([[enabledKey, true]])), false)
  })

  test('a group without an enabled leaf is never reported as disabled', () => {
    const global: FieldGroup = { id: 'general', title: '全局设置', fields: [] }

    assert.equal(groupDisabled(global, new Map()), false)
  })

  test('a field is staged only while the draft holds its path', () => {
    const field = toggleField(['tools', 'session_list', 'enabled'], true)

    assert.equal(isFieldStaged(field, new Map()), false)
    assert.equal(isFieldStaged(field, new Map([[pathKey(field.path), false]])), true)
    assert.equal(isFieldStaged(field, new Map([[pathKey(['ownership', 'record']), false]])), false)
  })
})

describe('draft arithmetic', () => {
  test('only staged fields count as changes', () => {
    const fields = [
      toggleField(['ownership', 'record'], true),
      toggleField(['permission', 'inherit'], true),
    ]
    const draft = new Map([[pathKey(['ownership', 'record']), false]])

    assert.equal(changeCount(fields, new Map()), 0)
    assert.equal(changeCount(fields, draft), 1)
  })

  test('a field staged back to its default is still a change', () => {
    const field: FieldDescriptor = {
      path: ['ownership', 'record'],
      key: 'record',
      label: 'Record',
      kind: FieldControlKind.Toggle,
      value: true,
      defaultValue: false,
    }

    assert.equal(changeCount([field], new Map([[pathKey(field.path), false]])), 1)
  })

  test('a control shows the staged value when there is one', () => {
    const field = toggleField(['ownership', 'record'], true)
    assert.equal(stagedValue(field, new Map()), true)
    assert.equal(stagedValue(field, new Map([[pathKey(field.path), false]])), false)
  })

  test('saving one group drops only that group’s staged values', () => {
    const fields = [
      toggleField(['ownership', 'record'], true),
      toggleField(['permission', 'inherit'], true),
    ]
    const group: FieldGroup = { id: 'general', title: '全局设置', fields }
    const draft = new Map([
      [pathKey(fields[0]?.path ?? []), false],
      [pathKey(fields[1]?.path ?? []), false],
    ])

    const left = withoutGroup(draft, { ...group, fields: [toggleField(['ownership', 'record'], true)] })

    assert.deepEqual([...left.keys()], [pathKey(['permission', 'inherit'])])
  })
})

describe('field groups', () => {
  test('no schema means no groups', () => {
    assert.deepEqual(fieldsFor(undefined, snapshotOf({})), [])
  })

  test('the plugin schema yields twenty groups and 65 leaves', () => {
    const schema = normalizeSchemaNode(mockConfigSchema())
    const groups = fieldsFor(schema, snapshotOf({}))

    assert.equal(groups.length, 20)
    assert.equal(leavesOf(groups).length, 65)
    assert.deepEqual(groups.map((group) => group.id).slice(0, 2), ['session_list', 'session_get'])
    assert.equal(groups[0]?.title, '列出会话')
    assert.equal(groups.at(-1)?.id, 'general')
    assert.equal(groups.at(-1)?.title, '全局设置')
  })
})

describe('tool sections', () => {
  test('the rail splits the nineteen tools into a session section of ten and a workspace section of nine', () => {
    const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))
    const sections = toolSections(groups)

    assert.deepEqual(sections.map((section) => section.section), TOOL_SECTIONS)
    assert.deepEqual(sections.map((section) => section.title), [
      sectionCopyOf(ToolSection.Session).title,
      sectionCopyOf(ToolSection.Workspace).title,
    ])
    assert.deepEqual(sections.map((section) => section.title), ['会话工具', '工作区工具'])
    assert.deepEqual(sections.map((section) => section.groups.length), [10, 9])
    assert.equal(sections[0]?.groups.every((group) => group.section === ToolSection.Session), true)
    assert.equal(sections[1]?.groups.every((group) => group.section === ToolSection.Workspace), true)
    // Every tool appears exactly once, in page order; the plugin-wide group is in neither section.
    assert.deepEqual(
      sections.flatMap((section) => section.groups.map((group) => group.id)),
      groups.filter(isToolGroup).map((group) => group.id),
    )
    assert.equal(sections.flatMap((section) => section.groups).some((group) => group.id === GLOBAL_GROUP_ID), false)
    assert.deepEqual(TOOL_SECTION_COPY[ToolSection.Session], sectionCopyOf(ToolSection.Session))
  })

  test('a tool whose section is unknown stays visible under the first section', () => {
    const groups = fieldsFor(normalizeSchemaNode(mockConfigSchema()), snapshotOf({}))
    const unknown: FieldGroup = { id: 'future_tool', title: 'Future Tool', fields: [] }
    const sections = toolSections([...groups, unknown])

    assert.equal(sections[0]?.groups.some((group) => group.id === 'future_tool'), true)
    assert.equal(sections[1]?.groups.some((group) => group.id === 'future_tool'), false)
    assert.equal(sections[0]?.groups.length, 11)
  })
})

describe('stylesheet', () => {
  test('every rendered class name is scoped to this section', () => {
    for (const name of Object.values(CONFIG_CLASS)) {
      assert.ok(name.startsWith('control-hub-config'), `${name} is not scoped to the section`)
      assert.ok(CONFIG_STYLESHEET.includes(`.${name}`), `${name} has no rule in the stylesheet`)
    }
  })

  test('the stylesheet is built on the Host design tokens the console names', () => {
    for (const token of [
      '--dsw-alias-label-primary',
      '--dsw-alias-label-secondary',
      '--dsw-alias-label-tertiary',
      '--dsw-alias-bg-base',
      '--dsw-alias-bg-layer-1',
      '--dsw-alias-bg-layer-2',
      '--dsw-alias-border-l2',
      '--dsw-alias-border-l3',
      '--dsw-alias-state-success-primary',
      '--dsw-alias-state-error-primary',
      '--dsw-alias-interactive-bg-hover',
      '--dsw-radius-md',
      '--ds-font-family-code',
      '--dsw-focus-ring-width',
      '--dsw-focus-ring-color',
    ]) {
      assert.ok(CONFIG_STYLESHEET.includes(token), `stylesheet does not use ${token}`)
    }
    // The accent pair is local (the Host's brand token is neutral), and it
    // brightens under the Host's dark theme.
    assert.ok(CONFIG_STYLESHEET.includes('--control-hub-accent'), 'local accent variable')
    assert.ok(CONFIG_STYLESHEET.includes('body[data-ds-dark-theme]'), 'dark-theme accent override')
  })

  test('the console keeps the Host proportions for cards, controls and the switch', () => {
    assert.ok(CONFIG_STYLESHEET.includes('border-radius: 20px'), 'hero radius')
    assert.ok(CONFIG_STYLESHEET.includes('border-radius: 18px'), 'console radius')
    assert.ok(CONFIG_STYLESHEET.includes('height: 36px'), 'input / button height')
    assert.ok(CONFIG_STYLESHEET.includes('min-width: 200px'), 'control column width')
    assert.ok(CONFIG_STYLESHEET.includes('width: 36px'), 'switch width')
    assert.ok(CONFIG_STYLESHEET.includes('height: 20px'), 'switch height')
    assert.ok(CONFIG_STYLESHEET.includes('translateX(16px)'), 'switch thumb travel')
  })

  test('group icons are inline SVG drawn by GroupIcon for every tool, not a text glyph', () => {
    const iconSource = readFileSync(new URL('../../src/client/ui/GroupIcon.tsx', import.meta.url), 'utf8')
    const groupSource = readFileSync(new URL('../../src/client/ui/ConfigGroup.tsx', import.meta.url), 'utf8')

    assert.ok(iconSource.includes('<svg'), 'GroupIcon should render an inline svg')
    assert.ok(groupSource.includes('GroupIcon'), 'ConfigGroup should render the group icon')
    assert.equal(groupSource.includes('▶'), false, 'ConfigGroup should not use a text chevron')
    // Every tool has a glyph entry keyed by its ToolName member, plus the plugin-wide group.
    for (const member of Object.keys(ToolName)) {
      assert.ok(iconSource.includes(`ToolName.${member}`), `GroupIcon is missing an icon for ${member}`)
    }
    assert.ok(iconSource.includes('GLOBAL_GROUP_ID'), 'GroupIcon should also key the plugin-wide glyph')
  })

  test('an existing stylesheet element is re-synced, not skipped, after a hot swap', () => {
    const source = readFileSync(new URL('../../src/client/ui/ConfigPanel.tsx', import.meta.url), 'utf8')

    assert.ok(
      source.includes('element.textContent !== CONFIG_STYLESHEET'),
      'mounting must refresh an existing <style> element to the current stylesheet',
    )
  })

  test('the rail and the panel share one fixed-height card, with no sticky pane', () => {
    assert.ok(CONFIG_STYLESHEET.includes('grid-template-columns: 252px minmax(0, 1fr)'), 'console columns')
    assert.ok(CONFIG_STYLESHEET.includes('height: clamp(560px, 66vh, 640px)'), 'console height')
    assert.ok(CONFIG_STYLESHEET.includes('overflow-y: auto'), 'the field list scrolls inside the card')
    assert.equal(CONFIG_STYLESHEET.includes('position: sticky'), false, 'nothing sticks to the viewport')
    assert.equal(CONFIG_STYLESHEET.includes('data-active'), false, 'panels are not stacked any more')
  })

  test('the companion and hero add decorative motion that respects reduced-motion preferences', () => {
    const companionSource = readFileSync(
      new URL('../../src/client/ui/NaiwaCompanion.tsx', import.meta.url),
      'utf8',
    )
    const groupSource = readFileSync(
      new URL('../../src/client/ui/ConfigGroup.tsx', import.meta.url),
      'utf8',
    )

    assert.ok(groupSource.includes('<NaiwaCompanion'), 'the panel renders the companion')
    assert.ok(companionSource.includes('aria-hidden="true"'), 'the companion is hidden from assistive tech')
    assert.ok(companionSource.includes('alt=""'), 'its image has an empty alt')
    assert.equal(companionSource.includes('CONFIG_COPY'), false, 'the companion adds no interface copy')
    for (const name of [
      'dsh-control-hub-float',
      'dsh-control-hub-glow',
      'dsh-control-hub-bubble-pop',
      'dsh-control-hub-twinkle',
      'dsh-control-hub-burst',
      'dsh-control-hub-wiggle',
      'dsh-control-hub-think',
      'dsh-control-hub-hop',
    ]) {
      assert.ok(CONFIG_STYLESHEET.includes(`@keyframes ${name}`), `${name} drives one of the decorative states`)
    }
    for (const selector of [
      `.${CONFIG_CLASS.companion}[data-mood='dirty']`,
      `.${CONFIG_CLASS.companion}[data-mood='saving']`,
      `.${CONFIG_CLASS.companion}[data-mood='saved']`,
      `.${CONFIG_CLASS.companion}[data-mood='locked']`,
      `.${CONFIG_CLASS.heroPoster}[data-pose='curious']`,
      `.${CONFIG_CLASS.heroPoster}[data-pose='standing']`,
    ]) {
      assert.ok(CONFIG_STYLESHEET.includes(selector), `${selector} styles a pose`)
    }
    assert.ok(CONFIG_STYLESHEET.includes('@media (prefers-reduced-motion: reduce)'), 'reduced motion is honored')
    assert.ok(CONFIG_STYLESHEET.includes('animation: none !important'), 'reduced motion switches off the loops')
  })

  test('the eyes, peeking character and butter palette are decorative motifs, not interface copy', () => {
    const panelSource = readFileSync(
      new URL('../../src/client/ui/ConfigPanel.tsx', import.meta.url),
      'utf8',
    )
    const peekSource = readFileSync(
      new URL('../../src/client/ui/NaiwaPeek.tsx', import.meta.url),
      'utf8',
    )
    const eyesSource = readFileSync(
      new URL('../../src/client/ui/NaiwaEyes.tsx', import.meta.url),
      'utf8',
    )

    assert.ok(panelSource.includes('<NaiwaPeek'), 'the console mounts the peeking character')
    assert.ok(panelSource.includes('<NaiwaEyes'), 'the hero silhouette carries the signature eyes')
    assert.ok(panelSource.includes('data-mood={companion}'), 'the peeking layer follows the form state')
    assert.ok(peekSource.includes('<svg'), 'the gripping hands are drawn inline')
    assert.ok(peekSource.includes('aria-hidden="true"'), 'the peeking layer is hidden from assistive tech')
    assert.ok(eyesSource.includes('aria-hidden="true"'), 'the eye pair is hidden from assistive tech')
    assert.equal(peekSource.includes('CONFIG_COPY'), false, 'the peeking layer adds no interface copy')
    assert.equal(eyesSource.includes('CONFIG_COPY'), false, 'the eyes add no interface copy')
    for (const name of [
      'dsh-control-hub-blink',
      'dsh-control-hub-peek-breathe',
      'dsh-control-hub-peek-look',
      'dsh-control-hub-peek-think',
      'dsh-control-hub-peek-hop',
      'dsh-control-hub-peek-hands',
      'dsh-control-hub-peek-tap',
    ]) {
      assert.ok(CONFIG_STYLESHEET.includes(`@keyframes ${name}`), `${name} drives a signature motif`)
    }
    for (const selector of [
      `.${CONFIG_CLASS.heroPosterFace}`,
      `.${CONFIG_CLASS.consolePeekHead}`,
      `.${CONFIG_CLASS.naiwaEyes}`,
      `.${CONFIG_CLASS.naiwaEyeIris}`,
    ]) {
      assert.ok(CONFIG_STYLESHEET.includes(selector), `${selector} is styled`)
    }
    assert.ok(CONFIG_STYLESHEET.includes(`.${CONFIG_CLASS.consoleFrame}[data-mood='dirty']`),
      'a staged edit steers the peeking eyes')
    assert.ok(CONFIG_STYLESHEET.includes(`.${CONFIG_CLASS.consoleFrame}[data-mood='saved']`),
      'a saved form gives the peeking character a happy reaction')
    for (const token of ['--control-hub-butter', '--control-hub-belly', '--control-hub-belly-ink']) {
      assert.ok(CONFIG_STYLESHEET.includes(token), `${token} carries the Naiwa-inspired palette`)
    }
    assert.ok(CONFIG_STYLESHEET.includes('border-radius: 999px'), 'the stat chips use the belly-pill shape')
  })

  test('the rail pins the plugin-wide group in a footer, renders both sections and keeps a switch in each tool row', () => {
    const railSource = readFileSync(new URL('../../src/client/ui/ToolRail.tsx', import.meta.url), 'utf8')
    const switchSource = readFileSync(new URL('../../src/client/ui/Switch.tsx', import.meta.url), 'utf8')
    const panelSource = readFileSync(new URL('../../src/client/ui/ConfigPanel.tsx', import.meta.url), 'utf8')

    assert.ok(railSource.includes('CONFIG_CLASS.railList'), 'the nineteen tools live in the scrolling list')
    assert.ok(railSource.includes('CONFIG_CLASS.railFoot'), 'the plugin-wide group lives in the pinned footer')
    assert.ok(railSource.includes('toolSections'), 'the rail renders the sections the view model returns')
    assert.ok(railSource.includes('CONFIG_CLASS.railSectionTitle'), 'each section renders its heading')
    assert.ok(railSource.includes('CONFIG_CLASS.railSection'), 'the rows are grouped per section')
    assert.ok(railSource.includes('<Switch'), 'each tool row renders a switch')
    assert.ok(switchSource.includes('role="switch"'), 'the shared switch carries the switch role')
    assert.ok(panelSource.includes('<ToolRail'), 'the page renders the rail component')
    assert.ok(panelSource.includes('key={selected.id}'), 'switching tools remounts the panel so its scroll starts at the top')
  })
})
