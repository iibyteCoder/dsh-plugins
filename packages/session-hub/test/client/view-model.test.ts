/**
 * Tests for the section's view model: the copy, the frame, the draft counters,
 * and the value conversions between a schema field and its control.
 *
 * These are the parts of the UI that can be wrong without a browser: an
 * off-by-one in a list edit, a select writing `'30'` where the schema wants the
 * number `30`, a dirty marker that counts a field the user staged back to its
 * default, or a save notice that tells the user the draft is wrong when it is
 * only stale. The components above this module only place what it returns.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { pathKey } from '../../src/client/model/draft.js'
import { FieldControlKind, type FieldDescriptor, type FieldGroup } from '../../src/client/model/field-model.js'
import { normalizeSchemaNode, type ConfigEnumOption } from '../../src/client/model/schema-tree.js'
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
  configFrame,
  fieldsFor,
  groupChangeLabel,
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
  unsavedLabel,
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
  return { path, label: path.join(' '), kind: FieldControlKind.Toggle, value, defaultValue: !value }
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
  return { path, label: path.join(' '), kind: FieldControlKind.Select, value, defaultValue: undefined, options }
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

describe('section copy', () => {
  test('the unsaved marker appears only once an edit is staged', () => {
    assert.equal(unsavedLabel(0), undefined)
    assert.equal(unsavedLabel(3), '3 项未保存')
  })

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
    assert.equal(CONFIG_COPY.title, '会话管理器配置')
    assert.equal(CONFIG_COPY.save, '保存')
    assert.equal(CONFIG_COPY.resetAll, '重置全部')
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
    const group: FieldGroup = { id: 'general', title: 'General', fields }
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

  test('the plugin schema yields eleven groups and 187 leaves', () => {
    const schema = normalizeSchemaNode(mockConfigSchema())
    const groups = fieldsFor(schema, snapshotOf({}))

    assert.equal(groups.length, 11)
    assert.equal(leavesOf(groups).length, 187)
    assert.deepEqual(groups.map((group) => group.id).slice(0, 2), ['session_list', 'session_get'])
    assert.equal(groups.at(-1)?.id, 'general')
  })
})

describe('stylesheet', () => {
  test('every rendered class name is scoped to this section', () => {
    for (const name of Object.values(CONFIG_CLASS)) {
      assert.ok(name.startsWith('shub-config'), `${name} is not scoped to the section`)
      assert.ok(CONFIG_STYLESHEET.includes(`.${name}`), `${name} has no rule in the stylesheet`)
    }
  })
})
