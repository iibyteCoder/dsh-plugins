/**
 * Unit tests for the field model.
 *
 * Two schema sources are exercised on purpose. The hand-written mock proves the
 * flattening rules (grouping, control mapping, fallback order) against a fixture
 * the test owns; the plugin's real rehydrated schema proves the same rules
 * produce this page's actual form — 11 groups and 187 leaves — and that the
 * defaults come from the schema, not from a table restated in the client.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  GLOBAL_GROUP_ID,
  FieldControlKind,
  buildFieldGroups,
  type FieldDescriptor,
  type FieldGroup,
} from '../../src/client/model/field-model.js'
import { normalizeSchemaNode } from '../../src/client/model/schema-tree.js'
import { DEFAULT_SETTINGS } from '../../src/config/resolve.js'
import {
  MOCK_POLICY_FIELDS,
  MOCK_TOOL_NAMES,
  booleanNode,
  mockConfigSchema,
  numberNode,
  objectNode,
  rehydrateConfigSchema,
  stringArrayNode,
  unionNode,
} from './fixture.js'

/**
 * Compare two config paths segment by segment.
 * @param left - one path.
 * @param right - the other path.
 * @returns whether both name the same path.
 */
function samePath(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index])
}

/**
 * Read one field out of the built groups.
 * @param groups - the built groups.
 * @param path - the field's path from the namespace section root.
 * @returns the descriptor.
 */
function fieldAt(groups: readonly FieldGroup[], path: readonly string[]): FieldDescriptor {
  for (const group of groups) {
    for (const field of group.fields) if (samePath(field.path, path)) return field
  }
  assert.fail(`no field at ${path.join('.')}`)
}

/**
 * Flatten every group's fields.
 * @param groups - the built groups.
 * @returns every descriptor, in page order.
 */
function allFields(groups: readonly FieldGroup[]): readonly FieldDescriptor[] {
  return groups.flatMap((group) => group.fields)
}

/**
 * Count descriptors per control kind.
 * @param fields - the descriptors.
 * @returns count by {@link FieldControlKind} value.
 */
function countByKind(fields: readonly FieldDescriptor[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const field of fields) counts[field.kind] = (counts[field.kind] ?? 0) + 1
  return counts
}

describe('field model', () => {
  test('builds one group per tool plus the plugin-wide group', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})

    assert.deepEqual(groups.map((group) => group.id), [...MOCK_TOOL_NAMES, GLOBAL_GROUP_ID])
    assert.deepEqual(groups.slice(0, -1).map((group) => group.title), [
      'Session List',
      'Session Get',
      'Session Create',
      'Session Update',
      'Session Close',
      'Session Open',
      'Session Send',
      'Session Wake',
      'Session Wait',
      'Session Search',
    ])
    assert.equal(groups.at(-1)?.title, 'General')
  })

  test('flattens the mock schema into 187 leaves', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})
    const fields = allFields(groups)

    assert.equal(groups.length, 11)
    assert.equal(fields.length, 187)
    for (const group of groups.slice(0, -1)) assert.equal(group.fields.length, MOCK_POLICY_FIELDS.length)
    assert.equal(groups.at(-1)?.fields.length, 7)
  })

  test('maps every leaf to the control its schema calls for', () => {
    const fields = allFields(buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {}))

    assert.deepEqual(countByKind(fields), {
      [FieldControlKind.Toggle]: 72,
      [FieldControlKind.Select]: 70,
      [FieldControlKind.Number]: 40,
      [FieldControlKind.Text]: 1,
      [FieldControlKind.StringList]: 4,
    })
  })

  test('a value the value tree carries wins over base and schema default', () => {
    const schema = normalizeSchemaNode(objectNode({ flag: booleanNode(true) }))
    const groups = buildFieldGroups(schema, { flag: false }, { flag: true })
    const field = fieldAt(groups, ['flag'])

    assert.equal(field.value, false)
    assert.equal(field.defaultValue, true)
    assert.equal(field.kind, FieldControlKind.Toggle)
  })

  test('a value tree that omits the field falls back to base', () => {
    const schema = normalizeSchemaNode(objectNode({ flag: booleanNode(true) }))
    const groups = buildFieldGroups(schema, {}, { flag: false })
    const field = fieldAt(groups, ['flag'])

    assert.equal(field.value, false)
    assert.equal(field.defaultValue, false)
  })

  test('a field neither tree carries falls back to the schema default', () => {
    const schema = normalizeSchemaNode(objectNode({
      nested: objectNode({ limit: numberNode({ min: 1, max: 200 }, 30) }),
    }))
    const field = fieldAt(buildFieldGroups(schema, {}, {}), ['nested', 'limit'])

    assert.equal(field.value, 30)
    assert.equal(field.defaultValue, 30)
    assert.equal(field.min, 1)
    assert.equal(field.max, 200)
  })

  test('a present empty list is a value, not a missing field', () => {
    const schema = normalizeSchemaNode(objectNode({
      filters: objectNode({ allowSessions: stringArrayNode() }),
    }))
    const field = fieldAt(buildFieldGroups(schema, { filters: { allowSessions: [] } }, {
      filters: { allowSessions: ['one'] },
    }), ['filters', 'allowSessions'])

    assert.deepEqual(field.value, [])
    assert.deepEqual(field.defaultValue, ['one'])
    assert.equal(field.kind, FieldControlKind.StringList)
  })

  test('labels a field with its path inside the group', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})

    assert.equal(fieldAt(groups, ['tools', 'session_list', 'allowTitle']).label, 'Allow Title')
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'replyMaxChars']).label, 'Reply Max Chars')
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'limit']).label, 'Limit')
    assert.equal(fieldAt(groups, ['filters', 'denyWorkspaces']).label, 'Deny Workspaces')
    assert.equal(fieldAt(groups, ['permission', 'defaultPreset']).label, 'Default Preset')
  })

  test('leaves no control can render produce no field', () => {
    const schema = normalizeSchemaNode(objectNode({
      allowWorkspaces: stringArrayNode(),
      unsupported: { type: 'dict', meta: {}, inner: { type: 'string', meta: {} } },
      numbers: { type: 'array', meta: { default: [] }, inner: { type: 'number', meta: {} } },
    }))
    const fields = allFields(buildFieldGroups(schema, {}, {}))

    assert.deepEqual(fields.map((field) => field.path), [['allowWorkspaces']])
  })

  test('a non-object root or an empty schema builds no group', () => {
    assert.deepEqual(buildFieldGroups(normalizeSchemaNode({ type: 'string', meta: {} }), {}, {}), [])
    assert.deepEqual(buildFieldGroups(normalizeSchemaNode(objectNode({})), {}, {}), [])
  })

  test('a single-field root lands in the plugin-wide group', () => {
    const schema = normalizeSchemaNode(objectNode({ record: booleanNode(true) }))
    const groups = buildFieldGroups(schema, { record: true }, { record: true })

    assert.equal(groups.length, 1)
    assert.equal(groups[0]?.id, GLOBAL_GROUP_ID)
    assert.deepEqual(groups[0]?.fields.map((field) => field.path), [['record']])
  })

  test('select fields carry the schema union options', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})
    const field = fieldAt(groups, ['tools', 'session_list', 'scope'])

    assert.equal(field.kind, FieldControlKind.Select)
    assert.deepEqual(field.options, [
      { value: 'all', label: 'All' },
      { value: 'workspace', label: 'Workspace' },
      { value: 'owned', label: 'Owned' },
    ])
  })

  test('the plugin-wide group holds ownership, permission and filters in schema order', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})
    const global = groups.at(-1)

    assert.ok(global !== undefined)
    assert.deepEqual(global.fields.map((field) => field.path), [
      ['ownership', 'record'],
      ['permission', 'inherit'],
      ['permission', 'defaultPreset'],
      ['filters', 'allowWorkspaces'],
      ['filters', 'denyWorkspaces'],
      ['filters', 'allowSessions'],
      ['filters', 'denySessions'],
    ])
    assert.deepEqual(global.fields.map((field) => field.kind), [
      FieldControlKind.Toggle,
      FieldControlKind.Toggle,
      FieldControlKind.Text,
      FieldControlKind.StringList,
      FieldControlKind.StringList,
      FieldControlKind.StringList,
      FieldControlKind.StringList,
    ])
  })

  test('the real config schema builds 11 groups and 187 leaves', () => {
    const schema = normalizeSchemaNode(rehydrateConfigSchema())
    const groups = buildFieldGroups(schema, DEFAULT_SETTINGS, DEFAULT_SETTINGS)
    const fields = allFields(groups)

    assert.deepEqual(groups.map((group) => group.id), [...MOCK_TOOL_NAMES, GLOBAL_GROUP_ID])
    assert.equal(fields.length, 187)
    assert.deepEqual(countByKind(fields), {
      [FieldControlKind.Toggle]: 72,
      [FieldControlKind.Select]: 70,
      [FieldControlKind.Number]: 40,
      [FieldControlKind.Text]: 1,
      [FieldControlKind.StringList]: 4,
    })
  })

  test('the real config schema supplies the per-tool defaults', () => {
    const groups = buildFieldGroups(
      normalizeSchemaNode(rehydrateConfigSchema()),
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    )

    assert.equal(fieldAt(groups, ['tools', 'session_list', 'limit']).value, 30)
    assert.equal(fieldAt(groups, ['tools', 'session_search', 'limit']).value, 20)
    assert.equal(fieldAt(groups, ['tools', 'session_update', 'allowSelf']).value, true)
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'allowSelf']).value, false)
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'replyMaxChars']).value, 2000)
    assert.equal(fieldAt(groups, ['permission', 'defaultPreset']).value, '')
    assert.deepEqual(fieldAt(groups, ['filters', 'allowSessions']).value, [])
    assert.equal(fieldAt(groups, ['ownership', 'record']).defaultValue, true)
    assert.equal(
      fieldAt(groups, ['tools', 'session_list', 'timeoutMaxMs']).kind,
      FieldControlKind.Number,
    )
    assert.equal(
      fieldAt(groups, ['tools', 'session_list', 'scope']).kind,
      FieldControlKind.Select,
    )
    const scope = fieldAt(groups, ['tools', 'session_list', 'scope'])
    assert.equal(scope.options?.length, 3)
    assert.equal(
      fieldAt(groups, ['tools', 'session_list', 'enabled']).kind,
      FieldControlKind.Toggle,
    )
  })

  test('a scalar description reaches its field', () => {
    const schema = normalizeSchemaNode(objectNode({
      limit: { type: 'number', meta: { default: 30, description: 'Rows per page.' } },
    }))
    const field = fieldAt(buildFieldGroups(schema, {}, {}), ['limit'])

    assert.equal(field.description, 'Rows per page.')
    assert.equal(field.kind, FieldControlKind.Number)
  })

  test('every scalar primitive maps to its own control', () => {
    const schema = normalizeSchemaNode(objectNode({
      count: { type: 'number', meta: { default: 1 } },
      flag: { type: 'boolean', meta: { default: false } },
      name: { type: 'string', meta: { default: '' } },
    }))
    const kinds = new Map(
      allFields(buildFieldGroups(schema, {}, {})).map((field) => [field.path.join('/'), field.kind]),
    )

    assert.equal(kinds.get('count'), FieldControlKind.Number)
    assert.equal(kinds.get('flag'), FieldControlKind.Toggle)
    assert.equal(kinds.get('name'), FieldControlKind.Text)
  })

  test('a closed value set without a description is still a select', () => {
    const schema = normalizeSchemaNode(objectNode({
      size: unionNode(['small', 'large'], 'small'),
    }))
    const field = fieldAt(buildFieldGroups(schema, {}, {}), ['size'])

    assert.equal(field.kind, FieldControlKind.Select)
    assert.deepEqual(field.options?.map((option) => option.value), ['small', 'large'])
  })
})
