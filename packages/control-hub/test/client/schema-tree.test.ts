/**
 * Unit tests for the schema-tree normalizer.
 *
 * The normalizer is the boundary between the Host's schemastery envelope and
 * every field, group and control the page renders, so the tests cover both the
 * classified shapes (object / union / array / scalar) and the parts it must not
 * guess at: an unclassified node has to come back as "nothing editable" instead
 * of an error or a control whose write the Host would reject.
 *
 * One test builds a real rehydrated schemastery node rather than a JSON literal,
 * because rehydrated nodes are *functions* while a JSON-parsed one is an object;
 * a guard that only accepted objects would fail on exactly the input the page
 * receives.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  ConfigNodeKind,
  ConfigScalarKind,
  humanizeLabel,
  normalizeSchemaNode,
  type ConfigArrayNode,
  type ConfigNode,
  type ConfigObjectNode,
  type ConfigScalarNode,
  type ConfigUnionNode,
} from '../../src/client/model/schema-tree.js'
import { objectNode, rehydrate, rehydrateConfigSchema } from './fixture.js'

/**
 * Narrow a normalized node to an object node.
 * @param node - any normalized node.
 * @returns the node, typed as an object node.
 */
function asObject(node: ConfigNode): ConfigObjectNode {
  if (node.kind !== ConfigNodeKind.Object) assert.fail(`expected an object node, got ${node.kind}`)
  return node
}

/**
 * Narrow a normalized node to a union node.
 * @param node - any normalized node.
 * @returns the node, typed as a union node.
 */
function asUnion(node: ConfigNode): ConfigUnionNode {
  if (node.kind !== ConfigNodeKind.Union) assert.fail(`expected a union node, got ${node.kind}`)
  return node
}

/**
 * Narrow a normalized node to an array node.
 * @param node - any normalized node.
 * @returns the node, typed as an array node.
 */
function asArray(node: ConfigNode): ConfigArrayNode {
  if (node.kind !== ConfigNodeKind.Array) assert.fail(`expected an array node, got ${node.kind}`)
  return node
}

/**
 * Narrow a normalized node to a scalar node.
 * @param node - any normalized node.
 * @returns the node, typed as a scalar node.
 */
function asScalar(node: ConfigNode): ConfigScalarNode {
  if (node.kind !== ConfigNodeKind.Scalar) assert.fail(`expected a scalar node, got ${node.kind}`)
  return node
}

/**
 * Read one child of an object node.
 * @param node - the object node.
 * @param key - the child's key.
 * @returns the child node.
 */
function child(node: ConfigObjectNode, key: string): ConfigNode {
  const found = node.children[key]
  if (found === undefined) assert.fail(`the object node has no ${JSON.stringify(key)} child`)
  return found
}

describe('schema tree', () => {
  test('normalizes an object node and keeps its children', () => {
    const node = asObject(normalizeSchemaNode(objectNode({
      flag: { type: 'boolean', meta: { default: true } },
      nested: { type: 'object', meta: {}, dict: { count: { type: 'number', meta: { default: 3 } } } },
    })))

    assert.deepEqual(Object.keys(node.children), ['flag', 'nested'])
    const nested = asObject(child(node, 'nested'))
    assert.equal(asScalar(child(nested, 'count')).scalar, ConfigScalarKind.Number)
  })

  test('classifies the three scalar primitives', () => {
    const shapes = [
      { raw: { type: 'string', meta: {} }, scalar: ConfigScalarKind.String },
      { raw: { type: 'number', meta: {} }, scalar: ConfigScalarKind.Number },
      { raw: { type: 'boolean', meta: {} }, scalar: ConfigScalarKind.Boolean },
    ]
    for (const shape of shapes) {
      const node = asScalar(normalizeSchemaNode(shape.raw))
      assert.equal(node.scalar, shape.scalar)
      assert.equal(node.defaultValue, undefined)
    }
  })

  test('carries a scalar default, description and number bounds', () => {
    const node = asScalar(normalizeSchemaNode({
      type: 'number',
      meta: { default: 30, min: 1, max: 200, description: 'Rows returned per page.' },
    }))

    assert.equal(node.defaultValue, 30)
    assert.equal(node.min, 1)
    assert.equal(node.max, 200)
    assert.equal(node.description, 'Rows returned per page.')
  })

  test('omits bounds a non-number scalar cannot use', () => {
    const node = asScalar(normalizeSchemaNode({ type: 'string', meta: { min: 1, max: 2 } }))

    assert.equal('min' in node, false)
    assert.equal('max' in node, false)
  })

  test('extracts union options from const members', () => {
    const node = asUnion(normalizeSchemaNode({
      type: 'union',
      meta: { default: 'all' },
      list: [
        { type: 'const', value: 'all', meta: {} },
        { type: 'const', value: 'owned', meta: {} },
      ],
    }))

    assert.deepEqual(node.options, [
      { value: 'all', label: 'All' },
      { value: 'owned', label: 'Owned' },
    ])
  })

  test('labels an option with its own description when it has one', () => {
    const node = asUnion(normalizeSchemaNode({
      type: 'union',
      meta: {},
      list: [
        { type: 'const', value: 'non-owned', meta: {} },
        { type: 'const', value: 'always', meta: { description: 'Ask even for your own sessions.' } },
      ],
    }))

    assert.deepEqual(node.options, [
      { value: 'non-owned', label: 'Non Owned' },
      { value: 'always', label: 'Ask even for your own sessions.' },
    ])
  })

  test('skips union members that are not readable consts', () => {
    const node = asUnion(normalizeSchemaNode({
      type: 'union',
      meta: {},
      list: [
        { type: 'number', meta: {} },
        { type: 'const', value: 7, meta: {} },
        { type: 'transform', meta: {} },
      ],
    }))

    assert.deepEqual(node.options, [{ value: 7, label: '7' }])
  })

  test('treats a union without const members as uneditable', () => {
    const node = asObject(normalizeSchemaNode({
      type: 'union',
      meta: {},
      list: [{ type: 'number', meta: {} }],
    }))

    assert.deepEqual(node.children, {})
  })

  test('normalizes an array node and its element schema', () => {
    const node = asArray(normalizeSchemaNode({
      type: 'array',
      meta: { default: [] },
      inner: { type: 'string', meta: {} },
    }))
    const inner = asScalar(node.inner)

    assert.equal(inner.scalar, ConfigScalarKind.String)
  })

  test('resolves a locale dictionary description to one string', () => {
    const withDefault = asScalar(normalizeSchemaNode({
      type: 'string',
      meta: { description: { '': 'Default locale text', zh: '中文说明' } },
    }))
    const withoutDefault = asScalar(normalizeSchemaNode({
      type: 'string',
      meta: { description: { zh: '只有中文' } },
    }))

    assert.equal(withDefault.description, 'Default locale text')
    assert.equal(withoutDefault.description, '只有中文')
  })

  test('never throws on shapes it does not classify', () => {
    const unclassified: readonly unknown[] = [
      undefined,
      null,
      42,
      'boolean',
      ['object'],
      {},
      { type: 'dict', meta: {}, inner: { type: 'string', meta: {} } },
      { type: 'const', value: 'only-a-union-member' },
      { type: 'any', meta: {} },
      { type: 'object', meta: {}, dict: 'not-a-dict' },
    ]
    for (const raw of unclassified) {
      const node = asObject(normalizeSchemaNode(raw))
      assert.deepEqual(node.children, {})
    }
  })

  test('accepts a rehydrated schemastery node, which is callable', () => {
    const live = rehydrate({
      uid: 1,
      refs: {
        1: { type: 'object', meta: {}, dict: { limit: 2, scope: 3 } },
        2: { type: 'number', meta: { step: 1, default: 30 }, dict: undefined, inner: undefined },
        3: { type: 'union', meta: {}, list: [4, 5] },
        4: { type: 'const', value: 'all', meta: {} },
        5: { type: 'const', value: 'owned', meta: {} },
      },
    })
    const node = asObject(normalizeSchemaNode(live))

    assert.equal(typeof live, 'function')
    assert.equal(asScalar(child(node, 'limit')).defaultValue, 30)
    assert.deepEqual(asUnion(child(node, 'scope')).options.map((option) => option.value), ['all', 'owned'])
  })

  test('normalizes the plugin config schema into its four root nodes', () => {
    const node = asObject(normalizeSchemaNode(rehydrateConfigSchema()))
    const tools = asObject(child(node, 'tools'))

    assert.deepEqual(Object.keys(node.children), ['tools', 'ownership', 'permission', 'filters'])
    assert.equal(Object.keys(tools.children).length, 19)
  })

  test('spells identifiers as labels', () => {
    const cases = [
      { identifier: 'allowTitle', label: 'Allow Title' },
      { identifier: 'replyMaxChars', label: 'Reply Max Chars' },
      { identifier: 'session_list', label: 'Session List' },
      { identifier: 'non-owned', label: 'Non Owned' },
      { identifier: 'record', label: 'Record' },
      { identifier: 'HTTPCode', label: 'HTTP Code' },
      { identifier: '', label: '' },
    ]
    for (const expected of cases) {
      assert.equal(humanizeLabel(expected.identifier), expected.label)
    }
  })
})
