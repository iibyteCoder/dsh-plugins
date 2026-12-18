import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

import type { ToolPolicyValues } from '../src/config/schema.js'
import { Config, ToolPolicy } from '../src/config/schema.js'
import { CONFIG_NAMESPACE } from '../src/config/namespace.js'
import {
  DEFAULT_SETTINGS,
  DEFAULT_TOOL_POLICIES,
  resolveSettings,
} from '../src/config/resolve.js'
import {
  ConfirmPolicy,
  CreateTaskPolicy,
  CreateWorkspacePolicy,
  PermissionScope,
  PermissionTargets,
  StatusFilter,
  ToolName,
  WakeDelivery,
} from '../src/shared/enums.js'
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_RECENT_MESSAGES,
  DEFAULT_TIMEOUT_MS,
  MAX_LIST_LIMIT,
  MAX_RECENT_MESSAGES,
  MAX_REPLY_CHARS,
  MAX_REPLY_MAX_CHARS,
  MAX_TIMEOUT_MS,
  MIN_LIST_LIMIT,
  MIN_RECENT_MESSAGES,
  MIN_REPLY_MAX_CHARS,
  MIN_TIMEOUT_MS,
  SEARCH_DEFAULT_LIMIT,
} from '../src/shared/limits.js'

/** The generic, schema-level defaults. */
const SCHEMA_DEFAULTS: ToolPolicyValues = {
  enabled: true,
  scope: 'all',
  targets: 'any',
  confirm: 'never',
  allowSelf: false,
  allowArchived: false,
  attribution: true,
  whenRunning: 'steer',
  task: 'required',
  workspace: 'any',
  allowTitle: true,
  allowModel: true,
  limit: 30,
  recent: 10,
  status: 'all',
  timeoutMaxMs: 120000,
  reply: true,
  replyMaxChars: 2000,
}

/**
 * Per-tool defaults that must not drift from the tools' historical behaviour.
 * Only fields that matter for the tool are listed; everything else is the
 * generic default.
 */
const EXPECTED_DEFAULTS: readonly (readonly [ToolName, Partial<ToolPolicyValues>])[] = [
  [ToolName.SessionList, { enabled: true, scope: 'all', limit: 30, status: 'all' }],
  [ToolName.SessionGet, { enabled: true, scope: 'all', recent: 10, limit: 30 }],
  [ToolName.SessionSearch, { enabled: true, scope: 'all', limit: 20 }],
  [
    ToolName.SessionCreate,
    { enabled: true, task: 'required', workspace: 'any', allowTitle: true, allowModel: true },
  ],
  [ToolName.SessionUpdate, { enabled: true, targets: 'any', confirm: 'never', allowSelf: true }],
  [ToolName.SessionClose, { enabled: true, targets: 'any', confirm: 'never', allowSelf: false }],
  [ToolName.SessionOpen, { enabled: true, targets: 'any', confirm: 'never' }],
  [
    ToolName.SessionSend,
    {
      enabled: true,
      targets: 'any',
      confirm: 'never',
      allowSelf: false,
      allowArchived: false,
      attribution: true,
    },
  ],
  [
    ToolName.SessionWake,
    {
      enabled: true,
      targets: 'any',
      confirm: 'never',
      allowSelf: false,
      allowArchived: false,
      whenRunning: 'steer',
      attribution: true,
    },
  ],
  [
    ToolName.SessionWait,
    { enabled: true, timeoutMaxMs: 120000, reply: true, replyMaxChars: 2000 },
  ],
]

describe('config', () => {
  test('the schemastery schema exposes the documented defaults', () => {
    assert.deepEqual(ToolPolicy({}), SCHEMA_DEFAULTS)

    const config = Config({})
    // The schema's per-tool defaults and the settings the resolver would run
    // with are the same object graph, so the policy a validated config carries
    // cannot drift from the policy the tools actually use.
    assert.deepEqual(config.tools.get(), DEFAULT_TOOL_POLICIES)
    assert.deepEqual(
      config.tools.get().session_search.limit,
      SEARCH_DEFAULT_LIMIT,
    )
    assert.deepEqual(config.ownership.get(), { record: true })
    assert.deepEqual(config.permission.get(), { inherit: true, defaultPreset: '' })
    assert.deepEqual(config.filters.get(), {
      allowWorkspaces: [],
      denyWorkspaces: [],
      allowSessions: [],
      denySessions: [],
    })
  })

  test('every policy node is a live reference, so a later config can reach it', () => {
    // The settings service shows and writes only these nodes; a plain value here
    // would mean the plugin can only ever see the config it mounted with.
    for (const config of [Config({}), Config({ tools: { session_list: { enabled: false } } })]) {
      assert.equal(typeof config.tools.get, 'function')
      assert.equal(typeof config.ownership.get, 'function')
      assert.equal(typeof config.permission.get, 'function')
      assert.equal(typeof config.filters.get, 'function')
    }
  })

  test('the tools node carries one fixed key per tool name, and no others', () => {
    // A dict-shaped node would accept any key and — because schemastery only
    // wraps fixed paths — could not be volatile, so the settings form would
    // render nothing. The equality is asserted in both directions, which is what
    // catches a tool added to the enum but not to the schema.
    const keys = Object.keys(Config({}).tools.get()).sort()
    assert.deepEqual(keys, Object.values(ToolName).sort())
  })

  test('a configured tool value survives validation inside the live node', () => {
    const config = Config({ tools: { session_list: { enabled: false, limit: 5 } } })
    const tools = config.tools.get()

    assert.equal(tools.session_list.enabled, false)
    assert.equal(tools.session_list.limit, 5)
    // Every other tool keeps the schema default instead of disappearing.
    assert.deepEqual(tools.session_get, SCHEMA_DEFAULTS)
  })

  test('every tool starts from its documented default', () => {
    for (const [name, expected] of EXPECTED_DEFAULTS) {
      const policy = DEFAULT_TOOL_POLICIES[name]
      for (const [field, value] of Object.entries(expected)) {
        assert.equal(
          (policy as unknown as Record<string, unknown>)[field],
          value,
          `${name}.${field}`,
        )
      }
    }
  })

  test('tools that share the generic policy stay on the schema defaults', () => {
    for (const name of [ToolName.SessionList, ToolName.SessionGet, ToolName.SessionClose, ToolName.SessionOpen]) {
      const policy = DEFAULT_TOOL_POLICIES[name]
      // The per-tool override table only changes what the tool actually uses.
      assert.equal(policy.allowArchived, false, `${name}.allowArchived`)
      assert.equal(policy.whenRunning, 'steer', `${name}.whenRunning`)
      assert.equal(policy.replyMaxChars, 2000, `${name}.replyMaxChars`)
    }
  })

  test('resolving nothing yields the same settings as the exported defaults', () => {
    assert.deepEqual(resolveSettings(undefined), DEFAULT_SETTINGS)
    assert.deepEqual(resolveSettings(null), DEFAULT_SETTINGS)
    assert.deepEqual(resolveSettings({}), DEFAULT_SETTINGS)
  })

  test('configured values override only the fields they name', () => {
    const settings = resolveSettings({
      tools: {
        session_list: { scope: 'owned', limit: 5, status: 'idle' },
        session_send: { confirm: 'always', allowSelf: true, attribution: false },
        session_wait: { reply: false, replyMaxChars: 100, timeoutMaxMs: 5000 },
      },
    })

    assert.equal(settings.tools[ToolName.SessionList].scope, 'owned')
    assert.equal(settings.tools[ToolName.SessionList].limit, 5)
    assert.equal(settings.tools[ToolName.SessionList].status, 'idle')
    // Untouched sibling fields keep their defaults.
    assert.equal(settings.tools[ToolName.SessionList].recent, 10)
    assert.equal(settings.tools[ToolName.SessionGet].scope, 'all')

    assert.equal(settings.tools[ToolName.SessionSend].confirm, 'always')
    assert.equal(settings.tools[ToolName.SessionSend].allowSelf, true)
    assert.equal(settings.tools[ToolName.SessionSend].attribution, false)
    assert.equal(settings.tools[ToolName.SessionSend].allowArchived, false)

    assert.equal(settings.tools[ToolName.SessionWait].reply, false)
    assert.equal(settings.tools[ToolName.SessionWait].replyMaxChars, 100)
    assert.equal(settings.tools[ToolName.SessionWait].timeoutMaxMs, 5000)
  })

  test('the dict merge keeps every tool independent', () => {
    const settings = resolveSettings({
      tools: {
        session_search: { limit: 7 },
        session_update: { allowSelf: false, targets: 'owned' },
        not_a_tool: { enabled: false },
      },
    })

    assert.equal(settings.tools[ToolName.SessionSearch].limit, 7)
    assert.equal(settings.tools[ToolName.SessionUpdate].allowSelf, false)
    assert.equal(settings.tools[ToolName.SessionUpdate].targets, 'owned')
    // An unknown tool key is ignored instead of creating a policy.
    assert.deepEqual(
      Object.keys(settings.tools).sort(),
      Object.values(ToolName).sort(),
    )
  })

  test('invalid values fall back to the default of that field', () => {
    const settings = resolveSettings({
      tools: {
        session_list: { limit: 0, status: 'archived' },
        session_get: { recent: 51 },
        session_search: { scope: 'bogus' },
        session_wake: { confirm: 'sometimes', whenRunning: 'later', attribution: 'no' },
        session_wait: { timeoutMaxMs: 999, replyMaxChars: 0, reply: 'yes' },
        session_create: { workspace: 'everywhere', task: 'maybe', allowTitle: 'yes' },
        session_send: { enabled: 'yes', allowArchived: 1 },
      },
    })

    // Invalid fields fall back, valid siblings survive.
    assert.equal(settings.tools[ToolName.SessionList].limit, 30)
    assert.equal(settings.tools[ToolName.SessionList].status, 'archived')
    assert.equal(settings.tools[ToolName.SessionGet].recent, 10)
    assert.equal(settings.tools[ToolName.SessionSearch].scope, 'all')
    assert.equal(settings.tools[ToolName.SessionWake].confirm, 'never')
    assert.equal(settings.tools[ToolName.SessionWake].whenRunning, 'steer')
    assert.equal(settings.tools[ToolName.SessionWake].attribution, true)
    assert.equal(settings.tools[ToolName.SessionWait].timeoutMaxMs, 120000)
    assert.equal(settings.tools[ToolName.SessionWait].replyMaxChars, 2000)
    assert.equal(settings.tools[ToolName.SessionWait].reply, true)
    assert.equal(settings.tools[ToolName.SessionCreate].workspace, 'any')
    assert.equal(settings.tools[ToolName.SessionCreate].task, 'required')
    assert.equal(settings.tools[ToolName.SessionCreate].allowTitle, true)
    assert.equal(settings.tools[ToolName.SessionSend].enabled, true)
    assert.equal(settings.tools[ToolName.SessionSend].allowArchived, false)
  })

  test('numeric values are cross-checked against tool bounds', () => {
    const settings = resolveSettings({
      tools: {
        session_search: { limit: 200 },
        session_list: { limit: 500 },
        session_get: { recent: 50 },
        session_wait: { timeoutMaxMs: 999999, replyMaxChars: 10000 },
      },
    })

    // 200 is a valid generic limit but the search backend only returns one page.
    assert.equal(settings.tools[ToolName.SessionSearch].limit, 20)
    assert.equal(settings.tools[ToolName.SessionList].limit, 30)
    // 50 is the maximum accepted recent count, not a fallback.
    assert.equal(settings.tools[ToolName.SessionGet].recent, 50)
    assert.equal(settings.tools[ToolName.SessionWait].timeoutMaxMs, 120000)
    assert.equal(settings.tools[ToolName.SessionWait].replyMaxChars, 10000)
  })

  test('null and undefined fields mean "use the default"', () => {
    const settings = resolveSettings({
      tools: {
        session_list: { enabled: null, scope: undefined, limit: null, status: undefined },
        session_search: { limit: null },
      },
      ownership: { record: null },
      filters: { denySessions: null },
    })

    assert.equal(settings.tools[ToolName.SessionList].enabled, true)
    assert.equal(settings.tools[ToolName.SessionList].scope, 'all')
    assert.equal(settings.tools[ToolName.SessionList].limit, 30)
    assert.equal(settings.tools[ToolName.SessionList].status, 'all')
    assert.equal(settings.tools[ToolName.SessionSearch].limit, 20)
    assert.deepEqual(settings.ownership, { record: true })
    assert.deepEqual(settings.filters.denySessions, [])
  })

  test('a malformed tool entry is ignored instead of failing the config', () => {
    for (const value of ['yes', 1, true, [], null]) {
      const settings = resolveSettings({ tools: { session_list: value } })
      assert.deepEqual(settings.tools[ToolName.SessionList], DEFAULT_TOOL_POLICIES[ToolName.SessionList])
    }
  })

  test('non-object configs degrade to the defaults without throwing', () => {
    for (const config of [null, undefined, 0, 'owned', true, [], () => {}]) {
      assert.deepEqual(resolveSettings(config), DEFAULT_SETTINGS)
    }
  })

  test('the host config object is never mutated by validation', () => {
    const config = {
      tools: {
        session_list: { limit: 0, scope: 'bogus' },
        session_send: { confirm: 'always' },
      },
      ownership: { record: false },
      filters: { denySessions: ['x'] },
    }
    const snapshot = structuredClone(config)

    resolveSettings(config)

    assert.deepEqual(config, snapshot)
  })

  test('ownership and filters are resolved independently', () => {
    const settings = resolveSettings({
      ownership: { record: false },
      filters: {
        allowWorkspaces: ['Alpha'],
        denyWorkspaces: ['Beta'],
        allowSessions: ['s1'],
        denySessions: ['s2', 3],
      },
    })

    assert.deepEqual(settings.ownership, { record: false })
    assert.deepEqual(settings.filters, {
      allowWorkspaces: ['Alpha'],
      denyWorkspaces: ['Beta'],
      allowSessions: ['s1'],
      denySessions: ['s2'],
    })
  })

  test('invalid ownership and filter shapes fall back to the defaults', () => {
    for (const ownership of ['no', 1, []]) {
      assert.deepEqual(resolveSettings({ ownership }).ownership, { record: true })
    }
    for (const filters of ['no', 1, []]) {
      assert.deepEqual(resolveSettings({ filters }).filters, DEFAULT_SETTINGS.filters)
    }
  })

  test('permission settings are resolved on their own', () => {
    const settings = resolveSettings({
      permission: { inherit: false, defaultPreset: '  read-only  ' },
    })

    assert.deepEqual(settings.permission, { inherit: false, defaultPreset: 'read-only' })
  })

  test('invalid permission values fall back to the per-field defaults', () => {
    for (const permission of ['no', 1, []]) {
      assert.deepEqual(resolveSettings({ permission }).permission, {
        inherit: true,
        defaultPreset: '',
      })
    }
    assert.deepEqual(
      resolveSettings({ permission: { inherit: 'yes', defaultPreset: 42 } }).permission,
      { inherit: true, defaultPreset: '' },
    )
  })

  test('a configured default preset does not change inheritance', () => {
    const settings = resolveSettings({ permission: { defaultPreset: 'read-only' } })

    assert.deepEqual(settings.permission, { inherit: true, defaultPreset: 'read-only' })
  })
})

describe('config namespace', () => {
  test('is the profile entry id the plugin ships', () => {
    // The settings service keys descriptors by the profile entry id, so a
    // client page that hard-codes anything other than this reads nothing.
    const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
    const entryId = /^\s*-?\s*id:\s*(\S+)\s*$/m.exec(patch)?.[1]

    assert.equal(entryId, CONFIG_NAMESPACE)
  })
})

/**
 * The config vocabularies as the schema accepts them: policy field → members.
 *
 * Derived from `shared/enums.ts` (not typed out again) so it cannot agree with
 * a stale copy of itself; the spellings themselves are pinned separately.
 */
const VOCABULARY_FIELDS: readonly (readonly [keyof ToolPolicyValues, readonly string[]])[] = [
  ['scope', Object.values(PermissionScope)],
  ['targets', Object.values(PermissionTargets)],
  ['confirm', Object.values(ConfirmPolicy)],
  ['whenRunning', Object.values(WakeDelivery)],
  ['task', Object.values(CreateTaskPolicy)],
  ['workspace', Object.values(CreateWorkspacePolicy)],
  ['status', Object.values(StatusFilter)],
]

describe('config vocabulary', () => {
  test('every vocabulary keeps the exact spellings a profile may contain', () => {
    // Changing a value here breaks existing `cordis.patch.yml` profiles: the
    // schema would reject the old spelling and fall back to the default.
    assert.deepEqual(Object.values(PermissionScope), ['all', 'workspace', 'owned'])
    assert.deepEqual(Object.values(PermissionTargets), ['owned', 'any'])
    assert.deepEqual(Object.values(ConfirmPolicy), ['never', 'non-owned', 'always'])
    assert.deepEqual(Object.values(WakeDelivery), ['steer', 'queue'])
    assert.deepEqual(Object.values(CreateTaskPolicy), ['required', 'optional'])
    assert.deepEqual(Object.values(CreateWorkspacePolicy), ['any', 'same', 'allowlist'])
    assert.deepEqual(Object.values(StatusFilter), ['all', 'running', 'idle', 'blank', 'archived'])
  })

  test('the schema defaults are members of those vocabularies', () => {
    const defaults = ToolPolicy({})

    assert.equal(defaults.scope, PermissionScope.All)
    assert.equal(defaults.targets, PermissionTargets.Any)
    assert.equal(defaults.confirm, ConfirmPolicy.Never)
    assert.equal(defaults.whenRunning, WakeDelivery.Steer)
    assert.equal(defaults.task, CreateTaskPolicy.Required)
    assert.equal(defaults.workspace, CreateWorkspacePolicy.Any)
    assert.equal(defaults.status, StatusFilter.All)
    for (const [field, members] of VOCABULARY_FIELDS) {
      assert.ok(
        members.includes(String(defaults[field])),
        `${field}: default ${String(defaults[field])} is not a member`,
      )
    }
  })

  test('the schema numeric defaults are the shared constants', () => {
    const defaults = ToolPolicy({})

    assert.equal(defaults.limit, DEFAULT_LIST_LIMIT)
    assert.equal(defaults.recent, DEFAULT_RECENT_MESSAGES)
    assert.equal(defaults.timeoutMaxMs, DEFAULT_TIMEOUT_MS)
    assert.equal(defaults.replyMaxChars, MAX_REPLY_CHARS)
  })

  test('the schema accepts exactly the enum members and rejects any other spelling', () => {
    for (const [field, members] of VOCABULARY_FIELDS) {
      for (const member of members) {
        const settings = resolveSettings({ tools: { session_list: { [field]: member } } })
        assert.equal(
          settings.tools[ToolName.SessionList][field],
          member,
          `session_list.${field} must accept "${member}"`,
        )
      }

      const bogus = resolveSettings({ tools: { session_list: { [field]: 'bogus-value' } } })
      assert.equal(
        bogus.tools[ToolName.SessionList][field],
        SCHEMA_DEFAULTS[field],
        `session_list.${field} must fall back to its default`,
      )
    }
  })

  test('the schema numeric bounds are the shared constants, inclusive', () => {
    const settings = resolveSettings({
      tools: {
        session_list: {
          limit: MAX_LIST_LIMIT,
          recent: MAX_RECENT_MESSAGES,
          timeoutMaxMs: MAX_TIMEOUT_MS,
          replyMaxChars: MAX_REPLY_MAX_CHARS,
        },
        session_get: { limit: MIN_LIST_LIMIT, recent: MIN_RECENT_MESSAGES },
        session_wait: { timeoutMaxMs: MIN_TIMEOUT_MS, replyMaxChars: MIN_REPLY_MAX_CHARS },
      },
    })

    assert.equal(settings.tools[ToolName.SessionList].limit, MAX_LIST_LIMIT)
    assert.equal(settings.tools[ToolName.SessionList].recent, MAX_RECENT_MESSAGES)
    assert.equal(settings.tools[ToolName.SessionList].timeoutMaxMs, MAX_TIMEOUT_MS)
    assert.equal(settings.tools[ToolName.SessionList].replyMaxChars, MAX_REPLY_MAX_CHARS)
    assert.equal(settings.tools[ToolName.SessionGet].limit, MIN_LIST_LIMIT)
    assert.equal(settings.tools[ToolName.SessionGet].recent, MIN_RECENT_MESSAGES)
    assert.equal(settings.tools[ToolName.SessionWait].timeoutMaxMs, MIN_TIMEOUT_MS)
    assert.equal(settings.tools[ToolName.SessionWait].replyMaxChars, MIN_REPLY_MAX_CHARS)
  })

  test('one step outside a shared bound falls back to the default', () => {
    const settings = resolveSettings({
      tools: {
        session_list: {
          limit: MAX_LIST_LIMIT + 1,
          recent: MAX_RECENT_MESSAGES + 1,
          timeoutMaxMs: MAX_TIMEOUT_MS + 1,
          replyMaxChars: MAX_REPLY_MAX_CHARS + 1,
        },
        session_get: { limit: MIN_LIST_LIMIT - 1, recent: MIN_RECENT_MESSAGES - 1 },
        session_wait: { timeoutMaxMs: MIN_TIMEOUT_MS - 1, replyMaxChars: MIN_REPLY_MAX_CHARS - 1 },
      },
    })

    assert.equal(settings.tools[ToolName.SessionList].limit, DEFAULT_LIST_LIMIT)
    assert.equal(settings.tools[ToolName.SessionList].recent, DEFAULT_RECENT_MESSAGES)
    assert.equal(settings.tools[ToolName.SessionList].timeoutMaxMs, DEFAULT_TIMEOUT_MS)
    assert.equal(settings.tools[ToolName.SessionList].replyMaxChars, MAX_REPLY_CHARS)
    assert.equal(settings.tools[ToolName.SessionGet].limit, DEFAULT_LIST_LIMIT)
    assert.equal(settings.tools[ToolName.SessionGet].recent, DEFAULT_RECENT_MESSAGES)
    assert.equal(settings.tools[ToolName.SessionWait].timeoutMaxMs, DEFAULT_TIMEOUT_MS)
    assert.equal(settings.tools[ToolName.SessionWait].replyMaxChars, MAX_REPLY_CHARS)
  })
})
