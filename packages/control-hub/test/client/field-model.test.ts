/**
 * Unit tests for the field model, the Chinese copy layer and the per-tool field
 * table.
 *
 * Two schema sources are exercised on purpose. The hand-written mock proves the
 * flattening rules (grouping, per-tool field selection, control mapping,
 * fallback order) against a fixture the test owns; the plugin's real rehydrated
 * schema proves the same rules produce this page's actual form — 20 groups and
 * 65 leaves (58 tool fields + 7 global) — and that the defaults come from the
 * schema, not from a table restated in the client.
 *
 * The copy and the per-tool table are contracts in their own right, so they
 * are tested directly as well as through the field model: every visible field
 * must carry Chinese copy, every select option must be translated, and the
 * per-tool attribution is pinned against the Host tool sources for the places
 * where a shared helper makes the read easy to mis-attribute (`session_send`
 * vs `session_wake` vs `session_wait`, and `session_open`'s unconditional
 * self-allowance). The nine workspace tools are frozen by `contract.md` §6:
 * they show `enabled`, plus `confirm` for `workspace_delete` /
 * `workspace_archive_sessions` only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  GLOBAL_GROUP_ID,
  FieldControlKind,
  buildFieldGroups,
  type FieldDescriptor,
  type FieldGroup,
} from '../../src/client/model/field-model.js'
import {
  GENERAL_GROUP_COPY,
  GLOBAL_FIELD_COPY,
  OPTION_COPY,
  POLICY_FIELD_COPY,
  TOOL_FIELD_COPY,
  TOOL_GROUP_COPY,
  TOOL_SECTION_COPY,
  fieldCopyOf,
  groupCopyOf,
  optionCopyOf,
  sectionCopyOf,
} from '../../src/client/model/field-copy.js'
import {
  POLICY_FIELD_KEYS,
  PolicyField,
  TOOL_POLICY_FIELDS,
  TOOL_SECTION,
  TOOL_SECTIONS,
  TOOLS_SECTION_KEY,
  ToolSection,
  toolSectionOf,
} from '../../src/client/model/tool-fields.js'
import {
  ConfigNodeKind,
  humanizeLabel,
  normalizeSchemaNode,
  type ConfigNode,
} from '../../src/client/model/schema-tree.js'
import { DEFAULT_SETTINGS } from '../../src/config/resolve.js'
import { ConfirmPolicy, TOOL_NAMES, ToolName } from '../../src/shared/enums.js'
import {
  MOCK_POLICY_FIELDS,
  MOCK_TOOL_NAMES,
  booleanNode,
  mockConfigSchema,
  mockToolPolicy,
  numberNode,
  objectNode,
  rehydrateConfigSchema,
  stringArrayNode,
  unionNode,
} from './fixture.js'

/** Matches one Han character, i.e. proof that a label is Chinese rather than a code key. */
const HAN = /[\u4e00-\u9fff]/

/** Root of the package's `src/` tree, for the source-attribution pins. */
const srcRoot = fileURLToPath(new URL('../../src/', import.meta.url))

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
 * Find one field in the built groups.
 * @param groups - the built groups.
 * @param path - the field's path from the namespace section root.
 * @returns the descriptor, or `undefined` when no group shows it.
 */
function findField(groups: readonly FieldGroup[], path: readonly string[]): FieldDescriptor | undefined {
  for (const group of groups) {
    for (const field of group.fields) if (samePath(field.path, path)) return field
  }
  return undefined
}

/**
 * Read one field out of the built groups, failing when it is absent.
 * @param groups - the built groups.
 * @param path - the field's path from the namespace section root.
 * @returns the descriptor.
 */
function fieldAt(groups: readonly FieldGroup[], path: readonly string[]): FieldDescriptor {
  const found = findField(groups, path)
  if (found !== undefined) return found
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

/**
 * Read one Host source file below `src/`.
 * @param relative - path relative to `src/`, with forward slashes.
 * @returns its text.
 */
function sourceOf(relative: string): string {
  return readFileSync(path.join(srcRoot, relative), 'utf8')
}

/**
 * Slice one top-level function out of a tool source file.
 *
 * The Host tool files put several tools in one module (`send.ts` declares send,
 * wake and wait), so a file-level scan cannot attribute a `policy.<field>` read
 * to a tool. Slicing from the function's declaration to the next top-level
 * declaration (the next function's JSDoc or signature) recovers the per-tool
 * scope; the follow-up helper reads (`authorize`, `effectiveTimeout`, …) are
 * then checked by the explicit assertions in the test that uses this.
 *
 * @param source - the tool file's text.
 * @param name - the function's name, e.g. `executeSessionSend`.
 * @returns the function body up to the next top-level declaration.
 */
function functionBody(source: string, name: string): string {
  const marker = `async function ${name}(`
  const start = source.indexOf(marker)
  assert.ok(start >= 0, `tool source no longer declares ${marker}`)
  const rest = source.slice(start + marker.length)
  const end = rest.search(/\n(?:async )?function |\n\/\*\*/)
  return end < 0 ? rest : rest.slice(0, end)
}

/**
 * The `policy.<field>` reads in a source slice, sorted and de-duplicated.
 * @param body - one function body.
 * @returns the field names read through `policy`.
 */
function policyReadsIn(body: string): readonly string[] {
  return [
    ...new Set(
      [...body.matchAll(/\bpolicy\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1] ?? ''),
    ),
  ].sort()
}

describe('field copy', () => {
  test('every tool and the global group carry a Chinese title and description', () => {
    assert.deepEqual(Object.keys(TOOL_GROUP_COPY).sort(), Object.values(ToolName).sort())
    assert.equal(Object.hasOwn(TOOL_GROUP_COPY, GLOBAL_GROUP_ID), false)
    for (const copy of [...Object.values(TOOL_GROUP_COPY), GENERAL_GROUP_COPY]) {
      assert.match(copy.title, HAN)
      assert.match(copy.description, HAN)
    }
    assert.equal(GENERAL_GROUP_COPY.title, '全局设置')
    assert.deepEqual(groupCopyOf(GLOBAL_GROUP_ID), GENERAL_GROUP_COPY)
    assert.equal(groupCopyOf(ToolName.SessionList), TOOL_GROUP_COPY[ToolName.SessionList])
    assert.equal(groupCopyOf('future_tool'), undefined)
    // Each rail section has its own Chinese heading, in the declared order.
    assert.deepEqual(TOOL_SECTIONS, [ToolSection.Session, ToolSection.Workspace])
    for (const section of TOOL_SECTIONS) {
      const copy = sectionCopyOf(section)
      assert.equal(copy, TOOL_SECTION_COPY[section])
      assert.match(copy.title, HAN)
    }
    assert.equal(sectionCopyOf(ToolSection.Session).title, '会话工具')
    assert.equal(sectionCopyOf(ToolSection.Workspace).title, '工作区工具')
  })

  test('every policy field is copied by field key and addressed through tools.<tool>.<key>', () => {
    assert.deepEqual(Object.keys(POLICY_FIELD_COPY).sort(), [...POLICY_FIELD_KEYS].sort())
    for (const key of POLICY_FIELD_KEYS) {
      const copy = POLICY_FIELD_COPY[key]
      assert.match(copy.label, HAN)
      assert.match(copy.description, HAN)
      assert.deepEqual(fieldCopyOf([TOOLS_SECTION_KEY, ToolName.SessionList, key]), copy)
      assert.deepEqual(fieldCopyOf([TOOLS_SECTION_KEY, 'future_tool', key]), copy)
    }
    assert.equal(fieldCopyOf([TOOLS_SECTION_KEY, ToolName.SessionList, 'customField']), undefined)
    assert.equal(fieldCopyOf([TOOLS_SECTION_KEY, ToolName.SessionList]), undefined)
  })

  test('the plugin-wide fields are copied by their full dotted path', () => {
    const paths: readonly (readonly string[])[] = [
      ['ownership', 'record'],
      ['permission', 'inherit'],
      ['permission', 'defaultPreset'],
      ['filters', 'allowWorkspaces'],
      ['filters', 'denyWorkspaces'],
      ['filters', 'allowSessions'],
      ['filters', 'denySessions'],
    ]
    assert.deepEqual(
      Object.keys(GLOBAL_FIELD_COPY).sort(),
      paths.map((segments) => segments.join('.')).sort(),
    )
    for (const segments of paths) {
      const copy = fieldCopyOf(segments)
      assert.ok(copy !== undefined, `${segments.join('.')} has no copy`)
      assert.match(copy.label, HAN)
      assert.match(copy.description, HAN)
    }
    assert.equal(fieldCopyOf(['ownership', 'unknown']), undefined)
    assert.equal(fieldCopyOf(['customField']), undefined)
  })

  test('every closed value of the seven select fields has its own Chinese label', () => {
    const selectFields = ['scope', 'targets', 'confirm', 'whenRunning', 'task', 'workspace', 'status']
    assert.deepEqual(Object.keys(OPTION_COPY).sort(), [...selectFields].sort())

    let values = 0
    for (const [fieldKey, table] of Object.entries(OPTION_COPY)) {
      assert.ok(table !== undefined, `${fieldKey} has no option table`)
      for (const [value, label] of Object.entries(table)) {
        values += 1
        assert.match(label, HAN, `${fieldKey}.${value} is not translated`)
        assert.notEqual(label, value)
        assert.equal(optionCopyOf(fieldKey, value), label)
      }
      assert.equal(optionCopyOf(fieldKey, 'bogus-value'), undefined)
    }
    assert.equal(values, 20)
    // The same raw value can mean different things in different fields.
    assert.equal(optionCopyOf('scope', 'all'), '全部会话')
    assert.equal(optionCopyOf('status', 'all'), '全部')
    assert.equal(optionCopyOf('enabled', 'true'), undefined)
    assert.equal(optionCopyOf('customField', 'all'), undefined)
  })

  test('workspace confirm overrides the shared wording per tool without touching the session copy', () => {
    const shared = POLICY_FIELD_COPY[PolicyField.Confirm]
    const sharedNonOwned = optionCopyOf(PolicyField.Confirm, ConfirmPolicy.NonOwned)
    assert.match(shared.description, /非自己创建的会话/)
    assert.equal(sharedNonOwned, '非自己创建的才确认')
    assert.deepEqual(
      Object.keys(TOOL_FIELD_COPY).sort(),
      [ToolName.WorkspaceArchiveSessions, ToolName.WorkspaceDelete].sort(),
    )

    for (const tool of [ToolName.WorkspaceDelete, ToolName.WorkspaceArchiveSessions]) {
      const copy = fieldCopyOf([TOOLS_SECTION_KEY, tool, PolicyField.Confirm])
      assert.ok(copy !== undefined, `${tool} has no workspace confirm copy`)
      assert.notDeepEqual(copy, shared)
      assert.equal(copy.label, shared.label)
      assert.match(copy.description, HAN)
      assert.match(copy.description, /非当前工作区/)
      assert.equal(copy.description, TOOL_FIELD_COPY[tool]?.[PolicyField.Confirm]?.field.description)
      // Workspace `non-owned` means "not the caller's current workspace", not "not created by the caller".
      assert.equal(optionCopyOf(PolicyField.Confirm, ConfirmPolicy.NonOwned, tool), '非当前工作区才确认')
      assert.notEqual(optionCopyOf(PolicyField.Confirm, ConfirmPolicy.NonOwned, tool), sharedNonOwned)
      for (const value of [ConfirmPolicy.Never, ConfirmPolicy.Always]) {
        assert.equal(optionCopyOf(PolicyField.Confirm, value, tool), optionCopyOf(PolicyField.Confirm, value))
      }
      assert.equal(optionCopyOf(PolicyField.Confirm, 'bogus-value', tool), undefined)
    }

    // Tools without an override keep the shared copy and labels.
    assert.deepEqual(fieldCopyOf([TOOLS_SECTION_KEY, ToolName.SessionList, PolicyField.Confirm]), shared)
    assert.equal(
      optionCopyOf(PolicyField.Confirm, ConfirmPolicy.NonOwned, ToolName.SessionList),
      sharedNonOwned,
    )
  })
})

describe('per-tool field table', () => {
  test('maps every ToolName and together covers the eighteen policy fields', () => {
    assert.deepEqual(Object.keys(TOOL_POLICY_FIELDS).sort(), Object.values(ToolName).sort())
    assert.deepEqual([...POLICY_FIELD_KEYS], [...MOCK_POLICY_FIELDS])

    const covered = new Set<string>()
    let total = 0
    for (const tool of TOOL_NAMES) {
      const fields = TOOL_POLICY_FIELDS[tool]
      assert.ok(fields.length > 0, `${tool} shows no field`)
      assert.equal(new Set(fields).size, fields.length, `${tool} lists a field twice`)
      for (const field of fields) {
        assert.ok(POLICY_FIELD_KEYS.includes(field), `${tool} lists unknown field ${field}`)
        covered.add(field)
      }
      total += fields.length
    }
    assert.equal(total, 58)
    assert.deepEqual([...covered].sort(), [...POLICY_FIELD_KEYS].sort())
  })

  test('the nine workspace tools show only enabled, plus confirm for delete and archive', () => {
    const workspaceTools = TOOL_NAMES.filter((tool) => toolSectionOf(tool) === ToolSection.Workspace)
    assert.deepEqual(workspaceTools, [
      ToolName.WorkspaceList,
      ToolName.WorkspaceCreate,
      ToolName.WorkspaceRename,
      ToolName.WorkspaceMove,
      ToolName.WorkspaceDelete,
      ToolName.WorkspaceMoveSession,
      ToolName.WorkspacePinSession,
      ToolName.WorkspaceUnpinSession,
      ToolName.WorkspaceArchiveSessions,
    ])
    for (const tool of workspaceTools) {
      const expected = tool === ToolName.WorkspaceDelete || tool === ToolName.WorkspaceArchiveSessions
        ? [PolicyField.Enabled, PolicyField.Confirm]
        : [PolicyField.Enabled]
      assert.deepEqual(TOOL_POLICY_FIELDS[tool], expected, `${tool} fields drifted from contract §6`)
    }
    const listed = new Set(workspaceTools.flatMap((tool) => TOOL_POLICY_FIELDS[tool]))
    assert.deepEqual([...listed].sort(), [PolicyField.Confirm, PolicyField.Enabled].sort())
  })

  test('every tool belongs to the session or workspace section, ten and nine', () => {
    assert.deepEqual(TOOL_SECTIONS, [ToolSection.Session, ToolSection.Workspace])
    assert.deepEqual(Object.keys(TOOL_SECTION).sort(), Object.values(ToolName).sort())
    const session = TOOL_NAMES.filter((tool) => toolSectionOf(tool) === ToolSection.Session)
    const workspace = TOOL_NAMES.filter((tool) => toolSectionOf(tool) === ToolSection.Workspace)
    assert.deepEqual(session, [
      ToolName.SessionList,
      ToolName.SessionGet,
      ToolName.SessionCreate,
      ToolName.SessionUpdate,
      ToolName.SessionClose,
      ToolName.SessionOpen,
      ToolName.SessionSend,
      ToolName.SessionWake,
      ToolName.SessionWait,
      ToolName.SessionSearch,
    ])
    assert.deepEqual(workspace, [
      ToolName.WorkspaceList,
      ToolName.WorkspaceCreate,
      ToolName.WorkspaceRename,
      ToolName.WorkspaceMove,
      ToolName.WorkspaceDelete,
      ToolName.WorkspaceMoveSession,
      ToolName.WorkspacePinSession,
      ToolName.WorkspaceUnpinSession,
      ToolName.WorkspaceArchiveSessions,
    ])
    assert.equal(session.length, 10)
    assert.equal(workspace.length, 9)
    assert.equal(toolSectionOf(GLOBAL_GROUP_ID), undefined)
    assert.equal(toolSectionOf('future_tool'), undefined)
  })

  test('every row follows the real schema field order', () => {
    const schema = normalizeSchemaNode(rehydrateConfigSchema())
    assert.ok(schema.kind === ConfigNodeKind.Object)
    const tools = schema.children[TOOLS_SECTION_KEY]
    assert.ok(tools !== undefined && tools.kind === ConfigNodeKind.Object)

    for (const tool of TOOL_NAMES) {
      const policy: ConfigNode | undefined = tools.children[tool]
      assert.ok(policy !== undefined && policy.kind === ConfigNodeKind.Object, `${tool} missing from schema`)
      const schemaOrder: readonly string[] = Object.keys(policy.children)
      assert.deepEqual(schemaOrder, [...POLICY_FIELD_KEYS], `${tool} schema field order drifted`)
      const listed: readonly string[] = TOOL_POLICY_FIELDS[tool]
      assert.deepEqual(
        [...listed],
        schemaOrder.filter((field) => listed.includes(field)),
        `${tool} is not listed in schema order`,
      )
    }
  })

  test('the subtle attributions match the Host tool sources', () => {
    const sendSource = sourceOf('tools/send.ts')
    const send = functionBody(sendSource, 'executeSessionSend')
    const wake = functionBody(sendSource, 'executeSessionWake')
    const wait = functionBody(sendSource, 'executeSessionWait')

    // deliver() takes only attribution; whenRunning is read by wake() alone.
    assert.deepEqual(policyReadsIn(send), ['allowSelf', 'attribution'])
    assert.deepEqual(policyReadsIn(wake), ['allowSelf', 'attribution', 'whenRunning'])
    assert.deepEqual(policyReadsIn(wait), ['reply', 'replyMaxChars'])
    // wait passes allowSelf = true and enforceArchive = false to authorizedTarget,
    // so its policy's allowSelf / allowArchived are never consulted.
    assert.match(wait, /authorizedTarget\([^)]*policy, true, false\)/)

    assert.ok(!TOOL_POLICY_FIELDS[ToolName.SessionSend].includes(PolicyField.WhenRunning))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionSend].includes(PolicyField.AllowArchived))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionWake].includes(PolicyField.WhenRunning))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionSend].includes(PolicyField.Attribution))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionWake].includes(PolicyField.Attribution))
    assert.ok(!TOOL_POLICY_FIELDS[ToolName.SessionWait].includes(PolicyField.AllowSelf))
    assert.ok(!TOOL_POLICY_FIELDS[ToolName.SessionWait].includes(PolicyField.AllowArchived))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionWait].includes(PolicyField.TimeoutMaxMs))

    // update / close / open share authorize(); open forces allowSelf to true, so
    // its policy.allowSelf and its own execute body never read the field.
    const manageSource = sourceOf('tools/manage.ts')
    assert.deepEqual(policyReadsIn(functionBody(manageSource, 'authorize')), [
      'allowSelf',
      'confirm',
      'targets',
    ])
    assert.match(functionBody(manageSource, 'authorize'), /verb === 'open' \? true : policy\.allowSelf/)
    assert.deepEqual(policyReadsIn(functionBody(manageSource, 'executeSessionOpen')), [])
    assert.ok(!TOOL_POLICY_FIELDS[ToolName.SessionOpen].includes(PolicyField.AllowSelf))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionUpdate].includes(PolicyField.AllowSelf))
    assert.ok(TOOL_POLICY_FIELDS[ToolName.SessionClose].includes(PolicyField.AllowSelf))

    // enabled is read for every tool by the registry's registration filter.
    assert.match(sourceOf('tools/registry.ts'), /\.enabled\b/)
    for (const tool of TOOL_NAMES) {
      assert.equal(TOOL_POLICY_FIELDS[tool][0], PolicyField.Enabled, `${tool} does not list enabled first`)
    }
  })
})

describe('field model', () => {
  test('builds one group per tool plus the plugin-wide group', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})

    assert.deepEqual(groups.map((group) => group.id), [...MOCK_TOOL_NAMES, GLOBAL_GROUP_ID])
    assert.deepEqual(groups.slice(0, -1).map((group) => group.title), [
      '列出会话',
      '查看会话',
      '创建会话',
      '修改会话',
      '归档会话',
      '恢复会话',
      '发送消息',
      '唤醒会话',
      '等待会话',
      '搜索会话',
      '列出工作区',
      '创建工作区',
      '重命名工作区',
      '调整工作区顺序',
      '删除工作区',
      '调整会话顺序',
      '置顶会话',
      '取消置顶',
      '归档工作区会话',
    ])
    for (const group of groups.slice(0, -1)) {
      assert.equal(group.description, groupCopyOf(group.id)?.description)
      assert.ok(group.description !== undefined)
    }
    assert.equal(groups.at(-1)?.title, '全局设置')
    assert.equal(groups.at(-1)?.description, GENERAL_GROUP_COPY.description)
  })

  test('tool groups carry their rail section; the plugin-wide group has none', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})

    for (const group of groups) {
      assert.equal(
        group.section,
        group.id === GLOBAL_GROUP_ID ? undefined : toolSectionOf(group.id),
        `${group.id} carries the wrong section`,
      )
    }
    assert.equal(groups.filter((group) => group.section === ToolSection.Session).length, 10)
    assert.equal(groups.filter((group) => group.section === ToolSection.Workspace).length, 9)
    assert.equal(groups.at(-1)?.section, undefined)
  })

  test('flattens the mock schema into the 65 leaves the page shows', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})
    const fields = allFields(groups)

    assert.equal(groups.length, 20)
    assert.equal(fields.length, 65)
    for (const group of groups.slice(0, -1)) {
      assert.deepEqual(
        group.fields.map((field) => field.key),
        [...TOOL_POLICY_FIELDS[group.id as ToolName]],
      )
    }
    assert.equal(groups.at(-1)?.fields.length, 7)
  })

  test('maps every shown leaf to the control its schema calls for', () => {
    const fields = allFields(buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {}))

    assert.deepEqual(countByKind(fields), {
      [FieldControlKind.Toggle]: 33,
      [FieldControlKind.Select]: 22,
      [FieldControlKind.Number]: 5,
      [FieldControlKind.Text]: 1,
      [FieldControlKind.StringList]: 4,
    })
  })

  test('every descriptor carries its leaf key, the path’s last segment', () => {
    const groups = buildFieldGroups(
      normalizeSchemaNode(rehydrateConfigSchema()),
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    )
    for (const field of allFields(groups)) {
      assert.equal(field.key, field.path[field.path.length - 1])
    }
    assert.equal(fieldAt(groups, ['tools', 'session_create', 'allowTitle']).key, 'allowTitle')
    assert.equal(fieldAt(groups, ['filters', 'denySessions']).key, 'denySessions')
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

  test('labels a field from the Chinese copy by its key', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})

    assert.equal(fieldAt(groups, ['tools', 'session_list', 'enabled']).label, '启用工具')
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'limit']).label, '返回条数')
    assert.equal(fieldAt(groups, ['tools', 'session_list', 'status']).label, '默认状态过滤')
    assert.equal(fieldAt(groups, ['filters', 'denyWorkspaces']).label, '工作区黑名单')
    assert.equal(fieldAt(groups, ['permission', 'defaultPreset']).label, '默认权限预设')
  })

  test('an unknown field key keeps the humanized label and the schema description', () => {
    const schema = normalizeSchemaNode(mockConfigSchema({
      custom: objectNode({
        customField: { type: 'string', meta: { default: 'x', description: 'Explained by the schema.' } },
      }),
    }))
    const field = fieldAt(buildFieldGroups(schema, {}, {}), ['custom', 'customField'])

    assert.equal(field.key, 'customField')
    assert.equal(field.label, 'Custom Field')
    assert.equal(field.description, 'Explained by the schema.')
    assert.equal(fieldCopyOf(['custom', 'customField']), undefined)
  })

  test('an unknown tool shows all of its fields, humanizing what has no copy', () => {
    const schema = normalizeSchemaNode(objectNode({
      [TOOLS_SECTION_KEY]: objectNode({
        future_tool: mockToolPolicy({
          customField: { type: 'string', meta: { default: 'x', description: 'Schema text.' } },
        }),
      }),
      ownership: objectNode({ record: booleanNode(true) }),
    }))
    const groups = buildFieldGroups(schema, {}, {})
    const future = groups.find((group) => group.id === 'future_tool')

    assert.ok(future !== undefined)
    assert.equal(future.title, 'Future Tool')
    assert.equal(future.description, undefined)
    assert.deepEqual(future.fields.map((field) => field.key), [...MOCK_POLICY_FIELDS, 'customField'])
    // Known policy keys still take the Chinese copy; only the unknown one falls back.
    assert.equal(future.fields[0]?.label, '启用工具')
    assert.equal(future.fields[0]?.description, POLICY_FIELD_COPY[PolicyField.Enabled].description)
    const custom = future.fields.at(-1)
    assert.equal(custom?.label, 'Custom Field')
    assert.equal(custom?.description, 'Schema text.')
  })

  test('a select option without copy keeps the schema label', () => {
    const schema = normalizeSchemaNode(objectNode({
      tools: objectNode({
        future_tool: objectNode({
          mode: unionNode(['fast', 'slow'], 'fast'),
        }),
      }),
    }))
    const field = fieldAt(buildFieldGroups(schema, {}, {}), ['tools', 'future_tool', 'mode'])

    assert.deepEqual(field.options, [
      { value: 'fast', label: 'Fast' },
      { value: 'slow', label: 'Slow' },
    ])
    assert.equal(optionCopyOf('mode', 'fast'), undefined)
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
    assert.equal(groups[0]?.title, '全局设置')
    assert.deepEqual(groups[0]?.fields.map((field) => field.path), [['record']])
  })

  test('select fields carry translated union options, in schema order', () => {
    const groups = buildFieldGroups(normalizeSchemaNode(mockConfigSchema()), {}, {})
    const field = fieldAt(groups, ['tools', 'session_list', 'scope'])

    assert.equal(field.kind, FieldControlKind.Select)
    assert.deepEqual(field.options, [
      { value: 'all', label: '全部会话' },
      { value: 'workspace', label: '当前工作区' },
      { value: 'owned', label: '仅自己创建的' },
    ])
    assert.deepEqual(fieldAt(groups, ['tools', 'session_list', 'status']).options?.map((option) => option.label), [
      '全部',
      '运行中',
      '空闲',
      '空白（从未运行）',
      '已归档',
    ])
    assert.deepEqual(fieldAt(groups, ['tools', 'session_create', 'workspace']).options?.map((option) => option.label), [
      '任意位置',
      '仅当前工作区',
      '白名单内',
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

  test('the real config schema builds 20 groups and 65 shown leaves', () => {
    const schema = normalizeSchemaNode(rehydrateConfigSchema())
    const groups = buildFieldGroups(schema, DEFAULT_SETTINGS, DEFAULT_SETTINGS)
    const fields = allFields(groups)

    assert.deepEqual(groups.map((group) => group.id), [...MOCK_TOOL_NAMES, GLOBAL_GROUP_ID])
    assert.equal(fields.length, 65)
    assert.deepEqual(countByKind(fields), {
      [FieldControlKind.Toggle]: 33,
      [FieldControlKind.Select]: 22,
      [FieldControlKind.Number]: 5,
      [FieldControlKind.Text]: 1,
      [FieldControlKind.StringList]: 4,
    })
    assert.equal(groups.filter((group) => group.section === ToolSection.Session).length, 10)
    assert.equal(groups.filter((group) => group.section === ToolSection.Workspace).length, 9)
    assert.equal(groups.at(-1)?.section, undefined)
    for (const group of groups.slice(0, -1)) {
      assert.deepEqual(
        group.fields.map((field) => field.key),
        [...TOOL_POLICY_FIELDS[group.id as ToolName]],
        `${group.id} does not show its table row`,
      )
    }
  })

  test('a tool group hides the fields its tool does not read', () => {
    const groups = buildFieldGroups(
      normalizeSchemaNode(rehydrateConfigSchema()),
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    )
    const list = groups.find((group) => group.id === ToolName.SessionList)

    assert.ok(list !== undefined)
    assert.deepEqual(list.fields.map((field) => field.key), ['enabled', 'scope', 'limit', 'status'])
    for (const hidden of ['targets', 'confirm', 'allowSelf', 'allowArchived', 'attribution', 'whenRunning',
      'task', 'workspace', 'allowTitle', 'allowModel', 'recent', 'timeoutMaxMs', 'reply', 'replyMaxChars']) {
      assert.equal(findField(groups, ['tools', 'session_list', hidden]), undefined, `session_list still shows ${hidden}`)
    }
    // "Reset all" walks only the rendered leaves; hidden ones keep their stored value.
    const leaves = allFields(groups)
    assert.equal(leaves.length, 65)
    assert.equal(leaves.some((field) => field.path[0] === 'tools' && field.path[1] === ToolName.SessionList && field.key === 'allowSelf'), false)
    assert.equal(findField(groups, ['tools', 'session_wait', 'allowSelf']), undefined)
    assert.equal(findField(groups, ['tools', 'session_wait', 'allowArchived']), undefined)
    // The workspace tools show only enabled; delete and archive add confirm.
    for (const tool of [ToolName.WorkspaceList, ToolName.WorkspaceCreate, ToolName.WorkspaceRename,
      ToolName.WorkspaceMove, ToolName.WorkspaceMoveSession, ToolName.WorkspacePinSession,
      ToolName.WorkspaceUnpinSession]) {
      const group = groups.find((candidate) => candidate.id === tool)
      assert.deepEqual(group?.fields.map((field) => field.key), [PolicyField.Enabled], `${tool} shows extra fields`)
    }
    for (const tool of [ToolName.WorkspaceDelete, ToolName.WorkspaceArchiveSessions]) {
      const group = groups.find((candidate) => candidate.id === tool)
      assert.deepEqual(
        group?.fields.map((field) => field.key),
        [PolicyField.Enabled, PolicyField.Confirm],
        `${tool} fields drifted from contract §6`,
      )
    }
    assert.equal(findField(groups, ['tools', 'workspace_list', 'confirm']), undefined)
    assert.ok(findField(groups, ['tools', 'workspace_delete', 'confirm']) !== undefined)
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
    assert.equal(fieldAt(groups, ['tools', 'session_send', 'allowSelf']).value, false)
    assert.equal(fieldAt(groups, ['tools', 'session_wait', 'replyMaxChars']).value, 2000)
    assert.equal(fieldAt(groups, ['permission', 'defaultPreset']).value, '')
    assert.deepEqual(fieldAt(groups, ['filters', 'allowSessions']).value, [])
    assert.equal(fieldAt(groups, ['ownership', 'record']).defaultValue, true)
    assert.equal(
      fieldAt(groups, ['tools', 'session_wait', 'timeoutMaxMs']).kind,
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
    assert.equal(fieldAt(groups, ['tools', 'workspace_list', 'enabled']).kind, FieldControlKind.Toggle)
    const workspaceConfirm = fieldAt(groups, ['tools', 'workspace_delete', 'confirm'])
    assert.equal(workspaceConfirm.kind, FieldControlKind.Select)
    assert.equal(workspaceConfirm.options?.length, 3)
    // contract §5 / D3: the two workspace tools that read confirm default to always.
    assert.equal(workspaceConfirm.value, ConfirmPolicy.Always)
    assert.equal(fieldAt(groups, ['tools', 'workspace_archive_sessions', 'confirm']).value, ConfirmPolicy.Always)
  })

  test('every field the real schema produces has Chinese copy, with no humanized fallback', () => {
    const groups = buildFieldGroups(
      normalizeSchemaNode(rehydrateConfigSchema()),
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    )
    const fields = allFields(groups)

    assert.equal(fields.length, 65)
    for (const field of fields) {
      const copy = fieldCopyOf(field.path)
      assert.ok(copy !== undefined, `${field.path.join('.')} has no Chinese copy`)
      assert.equal(field.label, copy.label, `${field.path.join('.')} label did not use the copy`)
      assert.equal(field.description, copy.description, `${field.path.join('.')} description did not use the copy`)
      assert.match(field.label, HAN, `${field.path.join('.')} label is not Chinese`)
      assert.match(field.description, HAN, `${field.path.join('.')} description is not Chinese`)
      assert.notEqual(field.label, humanizeLabel(field.key), `${field.path.join('.')} fell back to humanizeLabel`)
    }
  })

  test('every select option on the real page is translated, never a raw value', () => {
    const groups = buildFieldGroups(
      normalizeSchemaNode(rehydrateConfigSchema()),
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    )
    const selects = allFields(groups).filter((field) => field.kind === FieldControlKind.Select)

    assert.equal(selects.length, 22)
    let options = 0
    for (const field of selects) {
      assert.ok(field.options !== undefined && field.options.length > 0, `${field.path.join('.')} has no options`)
      const tool = field.path[0] === TOOLS_SECTION_KEY ? field.path[1] : undefined
      for (const option of field.options) {
        options += 1
        const raw = String(option.value)
        const translated = optionCopyOf(field.key, raw, tool)
        assert.ok(translated !== undefined, `${field.key}.${raw} has no Chinese option label`)
        assert.equal(option.label, translated)
        assert.notEqual(option.label, raw, `${field.key}.${raw} still shows its raw value`)
        assert.match(option.label, HAN, `${field.key}.${raw} is not Chinese`)
      }
    }
    assert.equal(options, 59)
    // The two workspace confirm selects carry the workspace wording.
    for (const tool of [ToolName.WorkspaceDelete, ToolName.WorkspaceArchiveSessions]) {
      assert.deepEqual(
        fieldAt(groups, ['tools', tool, PolicyField.Confirm]).options?.map((option) => option.label),
        ['从不', '非当前工作区才确认', '总是确认'],
      )
    }
    assert.deepEqual(
      fieldAt(groups, ['tools', ToolName.SessionList, PolicyField.Scope]).options?.map((option) => option.label),
      ['全部会话', '当前工作区', '仅自己创建的'],
    )
  })

  test('a scalar description reaches its field when no copy exists', () => {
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
