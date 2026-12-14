/**
 * The `defineTool` migration of the four read-only tools.
 *
 * The migration's value is not visible in a rendered result: it is the schema
 * the host enforces and the arguments the tool body receives. So this suite
 * asserts the two things a hand-written schema cannot do for itself:
 *
 * - the registered parameter schema is *exactly* what the host compiles from a
 *   declared property map — no hand-written `type: 'object'` shell survives,
 *   and a stray keyword would show up as a difference;
 * - a value outside a closed set is rejected by that schema with the accepted
 *   spellings, instead of being silently replaced by the configured default.
 *
 * The plugin's argument tolerance is asserted here too: a malformed scalar still
 * reads as "not provided", which is what keeps a hand-built call (and the old
 * call sites) working after the schema started rejecting real contract breaks.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  defineTool,
  parameterSchemaSpecToJsonSchema,
  type ParameterSchemaSpec,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings } from '../src/config/resolve.js'
import { StatusFilter } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import { createReadTools } from '../src/tools/read.js'
import { createSearchTool } from '../src/tools/search.js'
import { createSendTools } from '../src/tools/send.js'
import {
  coerceArguments,
  optionsHint,
  textOutput,
  withTolerantArguments,
} from '../src/tools/tool-definition.js'
import { executeTool, serviceContext, toolByName } from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

/** The read-only tools the first migration batch covers. */
const MIGRATED_TOOLS = ['session_list', 'session_get', 'session_search', 'session_wait'] as const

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

const ctx: HostContext = serviceContext({})

const VARIANTS: readonly (readonly [string, ResolvedSettings])[] = [
  ['default', createSettings()],
  [
    'hardened',
    createSettings({
      session_list: { status: 'running', limit: 5 },
      session_get: { recent: 0 },
      session_search: { limit: 5 },
      session_wait: { timeoutMaxMs: 5000, confirm: 'non-owned' },
    }),
  ],
]

/** The four migrated tools built from one config, in registration order. */
function migratedTools(settings: ResolvedSettings): ToolDefinition[] {
  const readSettings = fixedSettings(settings)
  return [
    ...createReadTools(ctx, readSettings),
    createSearchTool(ctx, readSettings),
    ...createSendTools(ctx, readSettings),
  ].filter((tool) => (MIGRATED_TOOLS as readonly string[]).includes(tool.name))
}

const toolsFor = new Map<string, ToolDefinition[]>(
  VARIANTS.map(([label, settings]) => [label, migratedTools(settings)]),
)

function migratedTool(name: string, label = 'default'): ToolDefinition {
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

describe('read tools declared with defineTool', () => {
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
        for (const [name, node] of Object.entries(parameterRoot(tool).properties ?? {})) {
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

  test('the status filter description names every value the enum accepts', () => {
    const accepted = Object.values(StatusFilter)

    for (const [label] of VARIANTS) {
      const status = parameterRoot(migratedTool('session_list', label)).properties?.status
      assert.ok(status !== undefined, `session_list.status missing in ${label} config`)
      assert.deepEqual(status.enum, accepted, `${label}: the enum must be the shared vocabulary`)
      assert.equal(status.type, 'string')

      const description = String(status.description)
      assert.ok(
        description.includes(optionsHint(accepted)),
        `${label}: the description must list the accepted values`,
      )
      for (const value of accepted) {
        assert.ok(description.includes(value), `${label}: "${value}" is missing from the description`)
      }
      assert.match(description, /"all" disables status filtering\./)
    }
  })

  test('a status outside the advertised set is rejected instead of silently replaced', async () => {
    const text = await executeTool(migratedTool('session_list'), { status: 'foo' })

    assert.match(text, /^session-hub: invalid arguments: /, text)
    for (const value of Object.values(StatusFilter)) {
      assert.ok(text.includes(`"${value}"`), `the rejection must list "${value}": ${text}`)
    }
    // The rejected call must not fall back to the configured default filter,
    // which would have looked like a normal (empty or unfiltered) listing.
    assert.doesNotMatch(text, /未找到匹配的会话/)
  })

  test('an accepted status still reaches the tool body', async () => {
    const text = await executeTool(migratedTool('session_list'), { status: StatusFilter.All })

    assert.doesNotMatch(text, /invalid arguments/)
    assert.equal(text, 'session-hub: sessionController service is unavailable in this profile')
  })

  test('a malformed scalar reads as not provided instead of failing the call', async () => {
    const list = await executeTool(migratedTool('session_list'), {
      limit: 'abc',
      offset: Number.POSITIVE_INFINITY,
      status: null,
    })
    assert.doesNotMatch(list, /invalid arguments/, list)

    assert.equal(
      await executeTool(migratedTool('session_get'), { session_id: 42 }),
      'session-hub: session_id is required',
    )
    assert.equal(
      await executeTool(migratedTool('session_search'), { query: '   ' }),
      'session-hub: query is required',
    )
  })
})

describe('tool definition helpers', () => {
  /** One parameter map covering every rule `coerceArguments` applies. */
  const declarations = {
    name: { type: 'string', description: 'name', required: true },
    note: { type: 'string', description: 'note' },
    status: { type: 'string', description: 'status', enum: ['all', 'running'] },
    limit: { type: 'integer', description: 'limit', default: 5 },
    confirm: { type: 'boolean', description: 'confirm' },
  } as const satisfies ParameterSchemaSpec

  /** The same declarations without a required member. */
  const optionalDeclarations = {
    note: { type: 'string', description: 'note' },
    status: { type: 'string', description: 'status', enum: ['all', 'running'] },
    limit: { type: 'integer', description: 'limit', default: 5 },
    confirm: { type: 'boolean', description: 'confirm' },
  } as const satisfies ParameterSchemaSpec

  test('textOutput projects the result string as text', () => {
    const output = textOutput()

    assert.deepEqual(output.schema, { type: 'string' })
    assert.deepEqual(output.render({}, 'hello'), [{ type: 'text', text: 'hello' }])
    assert.deepEqual(output.render({}, undefined), [{ type: 'text', text: '' }])
  })

  test('optionsHint spells a closed set out for the description', () => {
    assert.equal(optionsHint([]), 'One of: .')
    assert.equal(optionsHint(['all', 'running']), 'One of: all, running.')
  })

  test('coerceArguments trims strings, drops blanks of a closed set and truncates integers', () => {
    const decoded = coerceArguments(declarations, {
      name: '  caller  ',
      note: '   ',
      status: '   ',
      limit: '7.9',
      confirm: 'true',
      undeclared: 'dropped',
    })

    // `note` and `status` are blank and optional, `confirm` is not a boolean:
    // all three read as "not provided" instead of inventing a value.
    assert.deepEqual(decoded, { name: 'caller', limit: 7 })
  })

  test('coerceArguments materializes only a required blank string', () => {
    assert.deepEqual(coerceArguments(declarations, { name: '   ' }), { name: '' })
  })

  test('coerceArguments keeps a value it cannot mean for the host to reject', () => {
    assert.deepEqual(coerceArguments(declarations, { name: 'x', status: 'bogus' }), {
      name: 'x',
      status: 'bogus',
    })
    assert.deepEqual(coerceArguments(declarations, { name: 'x', limit: 0 }), { name: 'x', limit: 0 })
  })

  test('coerceArguments never invents a missing argument', () => {
    assert.deepEqual(coerceArguments(optionalDeclarations, {}), {})
    assert.deepEqual(coerceArguments(optionalDeclarations, null), {})
    assert.deepEqual(coerceArguments(optionalDeclarations, 'nope'), {})
    assert.deepEqual(coerceArguments(optionalDeclarations, { limit: Number.NaN }), {})
    assert.deepEqual(coerceArguments(optionalDeclarations, { limit: Infinity }), {})
    assert.deepEqual(coerceArguments(optionalDeclarations, { confirm: 1 }), {})
  })

  test('withTolerantArguments renders a rejected call and a thrown failure as text', async () => {
    const validated = withTolerantArguments(
      defineTool({
        name: 'probe',
        description: 'probe',
        parameters: declarations,
        output: textOutput(),
        async execute(args) {
          return `ok ${args.name}`
        },
      }),
      (rawArgs) => coerceArguments(declarations, rawArgs),
    )

    assert.equal(await executeTool(validated, { name: '  x  ' }), 'ok x')
    assert.equal(
      await executeTool(validated, { name: 'x', status: 'bogus' }),
      'session-hub: invalid arguments: "status" must be one of ["all","running"]',
    )

    const failing = withTolerantArguments(
      defineTool({
        name: 'failing',
        description: 'failing',
        parameters: declarations,
        output: textOutput(),
        async execute() {
          throw new Error('boom')
        },
      }),
      (rawArgs) => coerceArguments(declarations, rawArgs),
    )
    assert.equal(await executeTool(failing, { name: 'x' }), 'session-hub: boom')
  })
})
