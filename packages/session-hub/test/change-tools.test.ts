/**
 * The `defineTool` migration of the six change tools.
 *
 * The migration's value is the schema the host enforces and the arguments the
 * tool body receives, not the shape of a rendered result, so this suite asserts
 * the things a hand-written schema could not state for itself:
 *
 * - the registered parameter schema is *exactly* what the host compiles from a
 *   declared property map — no hand-written `type: 'object'` shell survives, and
 *   a stray keyword would show up as a difference;
 * - the resolved policy still decides which arguments exist: `title` and the
 *   model members follow `allowTitle`/`allowModel`, `message` follows `task`,
 *   and `confirm` exists only where the policy can demand it;
 * - the plugin's argument tolerance is unchanged: `confirm` counts only as the
 *   boolean `true`, and an unknown permission preset is still a business error
 *   rather than a schema rejection.
 *
 * The outward text of every tool is unchanged as well. The per-tool suites
 * (`create`, `manage`, `send`) assert it verbatim and were not touched by this
 * migration; the table below restates the cases reachable without a fake host,
 * so this suite owns the migration claim on its own.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, beforeEach, describe, test } from 'node:test'

import {
  parameterSchemaSpecToJsonSchema,
  type ParameterSchemaSpec,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings } from '../src/config/resolve.js'
import { ownerIndexPath, recordOwner } from '../src/host/owner-index.js'
import type { HostContext } from '../src/shared/types.js'
import { createSessionCreateTool } from '../src/tools/create.js'
import { createManageTools } from '../src/tools/manage.js'
import { createSendTools } from '../src/tools/send.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  toolByName,
} from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

/** The six change tools this batch migrates. */
const MIGRATED_TOOLS = [
  'session_create',
  'session_update',
  'session_close',
  'session_open',
  'session_send',
  'session_wake',
] as const

/** The tool names whose `confirm` argument the policy can require. */
const CONFIRMABLE_TOOLS = [
  'session_update',
  'session_close',
  'session_open',
  'session_send',
  'session_wake',
] as const

/** Keyword set the `defineTool` value-schema DSL accepts on one parameter node. */
const DSL_PROPERTY_KEYWORDS = new Set([
  'type',
  'description',
  'title',
  'default',
  'examples',
  'required',
  'enum',
])

/**
 * The contexts a tool needs to reach its own validation.
 *
 * `session_create` asks for the session controller before it looks at the
 * arguments, so the stub only has to exist; every other tool reports its own
 * text before touching a service.
 */
const ctx: HostContext = serviceContext({ sessionController: {} })

const CONFIRM_POLICIES: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  Object.fromEntries(CONFIRMABLE_TOOLS.map((name) => [name, { confirm: 'non-owned' }]))

const VARIANTS: readonly (readonly [string, ResolvedSettings])[] = [
  ['default', createSettings()],
  ['confirm', createSettings(CONFIRM_POLICIES)],
  [
    'trimmed',
    createSettings({
      session_create: { task: 'optional', allowTitle: false, allowModel: false },
    }),
  ],
]

/** The six migrated tools built from one config, in registration order. */
function changeTools(settings: ResolvedSettings): ToolDefinition[] {
  const readSettings = fixedSettings(settings)
  return [
    createSessionCreateTool(ctx, readSettings),
    ...createManageTools(ctx, readSettings),
    ...createSendTools(ctx, readSettings),
  ].filter((tool) => (MIGRATED_TOOLS as readonly string[]).includes(tool.name))
}

const toolsFor = new Map<string, ToolDefinition[]>(
  VARIANTS.map(([label, settings]) => [label, changeTools(settings)]),
)

function changeTool(name: string, label = 'default'): ToolDefinition {
  return toolByName(toolsFor.get(label) ?? [], name)
}

/** The raw schema of one tool's parameters, with the shape the DSL compiles. */
interface ParameterRoot {
  readonly type?: unknown
  readonly properties?: Readonly<Record<string, Record<string, unknown>>>
  readonly required?: readonly string[]
}

function parameterRoot(tool: ToolDefinition): ParameterRoot {
  return tool.parameters as unknown as ParameterRoot
}

function propertiesOf(tool: ToolDefinition): Readonly<Record<string, Record<string, unknown>>> {
  return parameterRoot(tool).properties ?? {}
}

/**
 * Rebuild the property map a registered schema was compiled from.
 *
 * `defineTool` moves `required: true` from a property to the object root, so the
 * declaration is reconstructed by moving it back: if the schema had any other
 * origin, the round trip below would not reproduce it byte for byte.
 */
function declaredSpec(tool: ToolDefinition): ParameterSchemaSpec {
  const root = parameterRoot(tool)
  const required = new Set(root.required ?? [])
  const spec: Record<string, Record<string, unknown>> = {}
  for (const [name, node] of Object.entries(root.properties ?? {})) {
    spec[name] = required.has(name) ? { ...node, required: true } : { ...node }
  }
  return spec as unknown as ParameterSchemaSpec
}

describe('change tools declared with defineTool', () => {
  const tempHome = createTempHome('session-hub-change-tools-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.rmSync(ownerIndexPath(), { force: true })
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('the registered schema is exactly what the host compiles from the declared map', () => {
    for (const [label] of VARIANTS) {
      for (const tool of toolsFor.get(label) ?? []) {
        assert.deepEqual(
          tool.parameters,
          parameterSchemaSpecToJsonSchema(declaredSpec(tool)),
          `${tool.name} (${label}): the schema must be generated from the declared property map`,
        )
      }
    }
  })

  test('a parameter schema keeps only the generated object root', () => {
    for (const [label] of VARIANTS) {
      for (const tool of toolsFor.get(label) ?? []) {
        const root = parameterRoot(tool)
        // An empty `required: []` would still fit the supported keyword subset,
        // so the exact key set is what proves no hand-written shell survives.
        const expected = root.required === undefined
          ? ['properties', 'type']
          : ['properties', 'required', 'type']
        assert.deepEqual(
          Object.keys(root).sort(),
          expected,
          `${tool.name} (${label}): a hand-written schema shell would add keys here`,
        )
        assert.equal(root.type, 'object')
      }
    }
  })

  test('every parameter node only uses keywords the DSL declares', () => {
    for (const [label] of VARIANTS) {
      for (const tool of toolsFor.get(label) ?? []) {
        for (const [name, node] of Object.entries(propertiesOf(tool))) {
          for (const keyword of Object.keys(node)) {
            assert.ok(
              DSL_PROPERTY_KEYWORDS.has(keyword),
              `${tool.name}.${name} (${label}): "${keyword}" is not a DSL keyword`,
            )
          }
        }
      }
    }
  })

  test('session_create requires the initial task only as the policy says', () => {
    assert.deepEqual(parameterRoot(changeTool('session_create')).required, ['message'])
    assert.equal(
      propertiesOf(changeTool('session_create')).message?.type,
      'string',
    )

    const optional = changeTool('session_create', 'trimmed')
    // `defineTool` omits the root list when no property is required; an absent
    // list and an empty one describe the same schema.
    assert.equal(parameterRoot(optional).required, undefined)
    assert.equal(propertiesOf(optional).message?.type, 'string')
  })

  test('session_create hides the title and model arguments when the policy disables them', () => {
    const defaults = propertiesOf(changeTool('session_create'))
    for (const name of ['title', 'model', 'provider', 'reasoning_effort']) {
      assert.equal(defaults[name]?.type, 'string', `session_create.${name} must be declared`)
    }

    const trimmed = propertiesOf(changeTool('session_create', 'trimmed'))
    for (const name of ['title', 'model', 'provider', 'reasoning_effort']) {
      assert.equal(name in trimmed, false, `session_create.${name} must be hidden`)
    }
  })

  test('confirm only exists where the policy can require it', () => {
    for (const name of CONFIRMABLE_TOOLS) {
      assert.equal(
        'confirm' in propertiesOf(changeTool(name)),
        false,
        `${name} (default) must omit confirm`,
      )
      const confirm = propertiesOf(changeTool(name, 'confirm')).confirm
      assert.equal(confirm?.type, 'boolean', `${name} (confirm policy) must declare confirm`)
    }
  })

  test('a string "true" is still not a confirmation', async () => {
    await recordOwner('target', 'other')
    const settings = createSettings(CONFIRM_POLICIES)

    for (const name of CONFIRMABLE_TOOLS) {
      const tool = toolByName(changeTools(settings), name)
      const args = name === 'session_send' || name === 'session_wake'
        ? { session_id: 'target', message: 'hello', confirm: 'true' }
        : { session_id: 'target', title: 'Renamed', confirm: 'true' }

      assert.equal(
        await executeTool(tool, args),
        'session-hub: CONFIRM_REQUIRED: session "target" is not owned by the calling session',
        `${name}: the string "true" must not authorize the call`,
      )
    }
  })

  test('an unknown permission preset is still a business error, not a schema rejection', async () => {
    const text = await executeTool(changeTool('session_update'), {
      session_id: 'caller',
      permission_preset: 'bogus',
    })

    assert.doesNotMatch(text, /invalid arguments/, text)
    assert.equal(text, 'session-hub: unknown preset "bogus"（无法读取宿主的权限预设目录）')
  })

  test('the outward text of every change tool is unchanged', async () => {
    const cases: readonly (readonly [string, unknown, string])[] = [
      ['session_create', {}, 'session-hub: message is required'],
      ['session_create', { message: '   ' }, 'session-hub: message is required'],
      ['session_update', {}, 'session-hub: session_id is required'],
      [
        'session_update',
        { session_id: 'caller', title: '   ' },
        'session-hub: nothing to update',
      ],
      ['session_close', {}, 'session-hub: session_id is required'],
      ['session_open', {}, 'session-hub: session_id is required'],
      ['session_send', { session_id: 'other' }, 'session-hub: message is required'],
      ['session_wake', { session_id: 'other' }, 'session-hub: message is required'],
      [
        'session_send',
        { session_id: 'caller', message: 'hi' },
        'session-hub: SELF_TARGET: a session cannot send a message to itself',
      ],
    ]

    for (const [name, args, expected] of cases) {
      assert.equal(await executeTool(changeTool(name), args), expected, `${name} ${JSON.stringify(args)}`)
    }
  })

  test('an empty workspace is still a request of its own', async () => {
    // The shared decoder reads a blank string as "not provided"; `workspace` is
    // the one argument where the blank string means "leave every group", so it
    // must survive decoding and count as a change on its own.
    const text = await executeTool(changeTool('session_update'), {
      session_id: 'caller',
      workspace: '',
    })

    assert.equal(
      text,
      ['已更新会话 caller', '- workspace: 本来就不在分组中（无变化）'].join('\n'),
    )
  })
})
