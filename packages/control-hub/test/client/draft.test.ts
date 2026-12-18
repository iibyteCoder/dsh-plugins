/**
 * Unit tests for the draft-to-op derivation.
 *
 * The interesting decisions all live here: an untouched form must write nothing,
 * a field edited back to its default must become `unset` (so the user layer stays
 * empty and the Host keeps owning the default), and a list whose contents did not
 * change must not become an op just because the draft holds a fresh array.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  SaveOpKind,
  diffDraft,
  pathKey,
  resetGroupPlan,
  toDraftMap,
  type DraftChange,
} from '../../src/client/model/draft.js'
import { FieldControlKind, type FieldDescriptor, type FieldGroup } from '../../src/client/model/field-model.js'

/**
 * Build one field descriptor for a test.
 * @param path - the field's path.
 * @param kind - the control kind.
 * @param value - the value in effect.
 * @param defaultValue - the value a reset restores.
 * @returns the descriptor.
 */
function field(
  path: readonly string[],
  kind: FieldControlKind,
  value: unknown,
  defaultValue: unknown,
): FieldDescriptor {
  return { path, key: path[path.length - 1] ?? '', label: path.join(' '), kind, value, defaultValue }
}

/** Three fields of different kinds, in a stable order. */
const FIELDS: readonly FieldDescriptor[] = [
  field(['tools', 'session_list', 'enabled'], FieldControlKind.Toggle, true, true),
  field(['tools', 'session_list', 'limit'], FieldControlKind.Number, 30, 30),
  field(['filters', 'allowSessions'], FieldControlKind.StringList, ['a'], []),
]

/** One group over {@link FIELDS}. */
const GROUP: FieldGroup = { id: 'session_list', title: 'Session List', fields: FIELDS }

describe('draft ops', () => {
  test('an empty draft produces no op', () => {
    assert.deepEqual(diffDraft(FIELDS, new Map()), { ops: [] })
  })

  test('a staged value equal to the current one produces no op', () => {
    const draft = new Map<string, unknown>([[pathKey(['tools', 'session_list', 'limit']), 30]])

    assert.deepEqual(diffDraft(FIELDS, draft), { ops: [] })
  })

  test('one changed boolean produces one set op', () => {
    const draft = new Map<string, unknown>([[pathKey(['tools', 'session_list', 'enabled']), false]])
    const plan = diffDraft(FIELDS, draft)

    assert.deepEqual(plan.ops, [
      { op: SaveOpKind.Set, path: ['tools', 'session_list', 'enabled'], value: false },
    ])
  })

  test('a value staged back to its default becomes an unset op', () => {
    const draft = new Map<string, unknown>([
      [pathKey(['tools', 'session_list', 'limit']), 30],
      [pathKey(['filters', 'allowSessions']), []],
    ])
    const changed = [
      field(['tools', 'session_list', 'limit'], FieldControlKind.Number, 55, 30),
      field(['filters', 'allowSessions'], FieldControlKind.StringList, ['b'], []),
    ]

    assert.deepEqual(diffDraft(changed, draft).ops, [
      { op: SaveOpKind.Unset, path: ['tools', 'session_list', 'limit'] },
      { op: SaveOpKind.Unset, path: ['filters', 'allowSessions'] },
    ])
  })

  test('several changes keep the field order, not the draft order', () => {
    const draft = new Map<string, unknown>([
      [pathKey(['filters', 'allowSessions']), ['z']],
      [pathKey(['tools', 'session_list', 'enabled']), false],
    ])
    const plan = diffDraft(FIELDS, draft)

    assert.deepEqual(plan.ops.map((op) => op.path), [
      ['tools', 'session_list', 'enabled'],
      ['filters', 'allowSessions'],
    ])
  })

  test('a draft entry for a path that is not an editable field is ignored', () => {
    const draft = new Map<string, unknown>([[pathKey(['tools', 'session_list', 'removed']), true]])

    assert.deepEqual(diffDraft(FIELDS, draft), { ops: [] })
  })

  test('lists are compared by content, not by identity', () => {
    const draft = new Map<string, unknown>([[pathKey(['filters', 'allowSessions']), ['a']]])

    assert.deepEqual(diffDraft(FIELDS, draft), { ops: [] })
    const extended = new Map<string, unknown>([[pathKey(['filters', 'allowSessions']), ['a', 'b']]])
    assert.equal(diffDraft(FIELDS, extended).ops.length, 1)
  })

  test('a removed list entry is an ordinary set of the whole list', () => {
    const draft = new Map<string, unknown>([[pathKey(['filters', 'allowSessions']), []]])
    const changed = [
      field(['filters', 'allowSessions'], FieldControlKind.StringList, ['a'], ['a']),
    ]

    assert.deepEqual(diffDraft(changed, draft).ops, [
      { op: SaveOpKind.Set, path: ['filters', 'allowSessions'], value: [] },
    ])
  })

  test('pathKey keeps paths a printable separator would merge apart', () => {
    assert.notEqual(pathKey(['a.b']), pathKey(['a', 'b']))
    assert.notEqual(pathKey(['tools', 'session_list']), pathKey(['tools', 'session', 'list']))
    assert.equal(pathKey(['tools', 'session_list']), pathKey(['tools', 'session_list']))
    assert.ok(pathKey(['a', 'b']).includes('\u0000'))
  })

  test('toDraftMap keys staged changes and lets the last one win', () => {
    const changes: readonly DraftChange[] = [
      { path: ['tools', 'session_list', 'limit'], value: 40 },
      { path: ['tools', 'session_list', 'limit'], value: 50 },
    ]
    const draft = toDraftMap(changes)

    assert.equal(draft.size, 1)
    assert.equal(draft.get(pathKey(['tools', 'session_list', 'limit'])), 50)
    assert.deepEqual(diffDraft(FIELDS, draft).ops, [
      { op: SaveOpKind.Set, path: ['tools', 'session_list', 'limit'], value: 50 },
    ])
  })

  test('resetGroupPlan unsets every leaf of the group in order', () => {
    assert.deepEqual(resetGroupPlan(GROUP).ops, [
      { op: SaveOpKind.Unset, path: ['tools', 'session_list', 'enabled'] },
      { op: SaveOpKind.Unset, path: ['tools', 'session_list', 'limit'] },
      { op: SaveOpKind.Unset, path: ['filters', 'allowSessions'] },
    ])
  })

  test('the op spellings are the wire spellings', () => {
    assert.deepEqual(Object.values(SaveOpKind).sort(), ['set', 'unset'])
  })
})
