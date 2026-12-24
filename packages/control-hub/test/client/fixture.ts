/**
 * Schema and value fixtures for the client model tests.
 *
 * Two sources, deliberately kept apart:
 *
 * - {@link mockConfigSchema} is a hand-written copy of the plugin config in the
 *   shape `ctx.settingsSchema.rehydrate` returns. The model tests run against it
 *   so a change to `src/config/schema.ts` cannot silently redefine the fixture
 *   they are supposed to catch.
 * - {@link rehydrateConfigSchema} is the real thing: the plugin's own schema,
 *   serialized and rehydrated the way the Host hands it to a browser half. The
 *   65-shown-field assertions run against that, so the copy above and the
 *   schema below must both hold for the suite to pass. (The schema itself has
 *   349 leaves before the per-tool table narrows each tool to the fields it
 *   reads; see `tool-fields.ts`.)
 */
import Schema from '@deepseek-ai/schemastery'

import { Config } from '../../src/config/schema.js'

/** The nineteen public tool names, in the order the schema declares them. */
export const MOCK_TOOL_NAMES: readonly string[] = [
  'session_list',
  'session_get',
  'session_create',
  'session_update',
  'session_close',
  'session_open',
  'session_send',
  'session_wake',
  'session_wait',
  'session_search',
  'workspace_list',
  'workspace_create',
  'workspace_rename',
  'workspace_move',
  'workspace_delete',
  'workspace_move_session',
  'workspace_pin_session',
  'workspace_unpin_session',
  'workspace_archive_sessions',
]

/** The 18 policy fields every tool carries, in schema order. */
export const MOCK_POLICY_FIELDS: readonly string[] = [
  'enabled',
  'scope',
  'targets',
  'confirm',
  'allowSelf',
  'allowArchived',
  'attribution',
  'whenRunning',
  'task',
  'workspace',
  'allowTitle',
  'allowModel',
  'limit',
  'recent',
  'status',
  'timeoutMaxMs',
  'reply',
  'replyMaxChars',
]

/** `PermissionScope` members, spelled as the schema's union spells them. */
const PERMISSION_SCOPES: readonly string[] = ['all', 'workspace', 'owned']

/** `PermissionTargets` members. */
const PERMISSION_TARGETS: readonly string[] = ['owned', 'any']

/** `ConfirmPolicy` members. */
const CONFIRM_POLICIES: readonly string[] = ['never', 'non-owned', 'always']

/** `WakeDelivery` members. */
const WAKE_DELIVERIES: readonly string[] = ['steer', 'queue']

/** `CreateTaskPolicy` members. */
const CREATE_TASKS: readonly string[] = ['required', 'optional']

/** `CreateWorkspacePolicy` members. */
const CREATE_WORKSPACES: readonly string[] = ['any', 'same', 'allowlist']

/** `StatusFilter` members. */
const STATUS_FILTERS: readonly string[] = ['all', 'running', 'idle', 'blank', 'archived']

/** Inclusive bounds of one mock number node. */
export interface MockNumberBounds {
  /** Smallest accepted value. */
  readonly min: number
  /** Largest accepted value. */
  readonly max: number
}

/**
 * One mock object node.
 * @param dict - child nodes by key.
 * @param meta - node metadata.
 * @returns the node as a rehydrated schema would expose it.
 */
export function objectNode(
  dict: Readonly<Record<string, unknown>>,
  meta: Readonly<Record<string, unknown>> = {},
): unknown {
  return { type: 'object', meta, dict }
}

/**
 * One mock boolean leaf.
 * @param defaultValue - the schema default.
 * @returns the node.
 */
export function booleanNode(defaultValue: boolean): unknown {
  return { type: 'boolean', meta: { default: defaultValue } }
}

/**
 * One mock number leaf.
 * @param bounds - inclusive bounds.
 * @param defaultValue - the schema default.
 * @returns the node.
 */
export function numberNode(bounds: MockNumberBounds, defaultValue: number): unknown {
  return {
    type: 'number',
    meta: { step: 1, min: bounds.min, max: bounds.max, default: defaultValue },
  }
}

/**
 * One mock string leaf.
 * @param defaultValue - the schema default.
 * @returns the node.
 */
export function stringNode(defaultValue = ''): unknown {
  return { type: 'string', meta: { default: defaultValue } }
}

/**
 * One mock string-list leaf.
 * @returns the node.
 */
export function stringArrayNode(): unknown {
  return { type: 'array', meta: { default: [] }, inner: { type: 'string', meta: {} } }
}

/**
 * One mock closed value set.
 * @param values - the accepted values, as `const` members.
 * @param defaultValue - the schema default.
 * @returns the node.
 */
export function unionNode(values: readonly string[], defaultValue: string): unknown {
  return {
    type: 'union',
    meta: { default: defaultValue },
    list: values.map((value) => ({ type: 'const', value, meta: {} })),
  }
}

/**
 * One mock tool policy: the 18 fields of `ToolPolicy`, in schema order.
 * @param extra - additional fields appended after the 18, for drift/fallback cases.
 * @returns the node.
 */
export function mockToolPolicy(extra: Readonly<Record<string, unknown>> = {}): unknown {
  return objectNode({
    enabled: booleanNode(true),
    scope: unionNode(PERMISSION_SCOPES, 'all'),
    targets: unionNode(PERMISSION_TARGETS, 'any'),
    confirm: unionNode(CONFIRM_POLICIES, 'never'),
    allowSelf: booleanNode(false),
    allowArchived: booleanNode(false),
    attribution: booleanNode(true),
    whenRunning: unionNode(WAKE_DELIVERIES, 'steer'),
    task: unionNode(CREATE_TASKS, 'required'),
    workspace: unionNode(CREATE_WORKSPACES, 'any'),
    allowTitle: booleanNode(true),
    allowModel: booleanNode(true),
    limit: numberNode({ min: 1, max: 200 }, 30),
    recent: numberNode({ min: 0, max: 50 }, 10),
    status: unionNode(STATUS_FILTERS, 'all'),
    timeoutMaxMs: numberNode({ min: 1000, max: 600000 }, 120000),
    reply: booleanNode(true),
    replyMaxChars: numberNode({ min: 1, max: 10000 }, 2000),
    ...extra,
  })
}

/**
 * The mock config schema: `tools` with nineteen policies, then the four
 * plugin-wide nodes, i.e. 349 leaves when flattened, of which the page shows
 * the 65 the per-tool field table keeps.
 * @param extra - additional root nodes, appended after the four real ones.
 * @returns the whole-root schema node.
 */
export function mockConfigSchema(extra: Readonly<Record<string, unknown>> = {}): unknown {
  const tools = Object.fromEntries(MOCK_TOOL_NAMES.map((name) => [name, mockToolPolicy()]))
  return objectNode({
    tools: objectNode(tools, { default: {}, volatile: true }),
    ownership: objectNode({ record: booleanNode(true) }, { default: {}, volatile: true }),
    permission: objectNode(
      { inherit: booleanNode(true), defaultPreset: stringNode('') },
      { default: {}, volatile: true },
    ),
    filters: objectNode(
      {
        allowWorkspaces: stringArrayNode(),
        denyWorkspaces: stringArrayNode(),
        allowSessions: stringArrayNode(),
        denySessions: stringArrayNode(),
      },
      { default: {}, volatile: true },
    ),
    ...extra,
  })
}

/**
 * Rehydrate one serialized `schema.toJSON()` envelope.
 *
 * This is the Host's own step (`SettingsSchemaService.rehydrate`), copied here
 * because a client test has no service: schemastery's envelope is `{ uid, refs }`
 * and `new Schema(envelope)` turns the refs back into live nodes, which is also
 * the only way to obtain the callable node shape the normalizer must accept.
 * @param serialized - the envelope.
 * @returns the live root node.
 */
export function rehydrate(serialized: unknown): unknown {
  return new Schema(serialized as Parameters<typeof Schema>[0])
}

/**
 * The plugin's real config schema, serialized and rehydrated.
 * @returns the live root node the model normalizes.
 */
export function rehydrateConfigSchema(): unknown {
  const serialized: unknown = JSON.parse(JSON.stringify(Config.toJSON()))
  return rehydrate(serialized)
}
