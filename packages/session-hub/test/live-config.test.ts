/**
 * The config is live: what the plugin reads, and when.
 *
 * The four policy nodes of `Config` are volatile, so the host does not hand the
 * plugin values — it hands it references, and a settings edit commits a new
 * snapshot into the same references without remounting the plugin. Everything
 * that depends on that has to be proved here rather than by reading the code:
 *
 * - the resolver reads the reference on every call (a cached read would look
 *   correct once and stay stale forever);
 * - a tool reads the settings when it runs, so a policy edited between two calls
 *   applies to the second one — while its model-facing parameter schema, which
 *   the host validated once, deliberately does not move;
 * - `enabled` is the one registration-time decision: flipping it changes the
 *   tool table only on the next mount.
 *
 * `LiveNode` is a hand-rolled stand-in for the host's reference on purpose. The
 * real one comes from cosmokit, whose write path is internal to the loader; what
 * this plugin depends on is only the reading contract (`get()` returns the
 * current immutable snapshot), and that is exactly what the stand-in offers. The
 * end-to-end proof with the real reference lives outside the repository (S40
 * probe), because it needs the loader's commit step.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, beforeEach, describe, test } from 'node:test'

import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import { readConfig } from '../src/config/live.js'
import { resolveSettings, type SettingsReader } from '../src/config/resolve.js'
import { Config } from '../src/config/schema.js'
import { ownerIndexPath } from '../src/host/owner-index.js'
import { apply } from '../src/index.js'
import { DEFAULT_LIST_LIMIT } from '../src/shared/limits.js'
import { ToolName } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import { createTools } from '../src/tools/registry.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  type FakeExec,
} from './helpers/fixtures.js'

const callerId = 'caller'
const exec: FakeExec = { agent: { id: callerId } }

/** One config node the host owns and can update in place. */
interface LiveNode {
  /** @returns the current immutable snapshot. */
  get(): unknown
  /** Replace the snapshot, exactly as the loader's volatile commit does. */
  commit(next: unknown): void
}

/** A plugin config whose four policy nodes are live references. */
interface LiveConfig {
  readonly tools: LiveNode
  readonly ownership: LiveNode
  readonly permission: LiveNode
  readonly filters: LiveNode
}

/** Build one live node holding `initial`. */
function liveNode(initial: unknown = {}): LiveNode {
  let current = initial
  return {
    get: () => current,
    commit: (next) => {
      current = next
    },
  }
}

/** Build a config the host could update while the plugin runs. */
function liveConfig(): LiveConfig {
  return {
    tools: liveNode(),
    ownership: liveNode(),
    permission: liveNode(),
    filters: liveNode(),
  }
}

/** Mount the plugin on a registrar and return the tool names it registered. */
function registeredNames(config?: unknown): string[] {
  const names: string[] = []
  const ctx = {
    tools: {
      register: (tool: ToolDefinition): (() => void) => {
        names.push(tool.name)
        return () => {}
      },
    },
  }
  apply(ctx as unknown as Context, config)
  return names
}

/** The host services `session_send` touches, recording each delivered message. */
function sendContext(): { readonly ctx: HostContext; readonly delivered: string[] } {
  const delivered: string[] = []
  const agent = {
    status: 'idle',
    inject: (): void => {
      delivered.push('inject')
    },
    followup: (): void => {
      delivered.push('followup')
    },
    steer: (): void => {
      delivered.push('steer')
    },
  }
  const ctx = serviceContext({
    sessionController: { resolveAgent: async (): Promise<unknown> => ({ agent }) },
    workspaceRegistry: { archivedSessionIds: [] as readonly string[] },
    agents: { get: () => undefined },
  })
  return { ctx, delivered }
}

describe('live config', () => {
  const tempHome = createTempHome('session-hub-live-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.rmSync(ownerIndexPath(), { force: true })
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('readConfig answers with the current value of every node', () => {
    const config = liveConfig()

    assert.deepEqual(readConfig(config), {
      tools: {},
      ownership: {},
      permission: {},
      filters: {},
      hostValidated: true,
    })

    config.tools.commit({ session_list: { limit: 5 } })
    assert.deepEqual(readConfig(config).tools, { session_list: { limit: 5 } })
  })

  test('readConfig tolerates anything a caller may pass', () => {
    const absent: Record<string, unknown> = {
      tools: undefined,
      ownership: undefined,
      permission: undefined,
      filters: undefined,
      // Nothing was read through a host reference, so the resolver validates.
      hostValidated: false,
    }

    for (const config of [undefined, null, 0, 'owned', true, [], () => {}, {}]) {
      assert.deepEqual(readConfig(config), absent, String(config))
    }
    // A present but non-reference node is read as-is, not unwrapped.
    assert.deepEqual(readConfig({ tools: 'yes' }), { ...absent, tools: 'yes' })
  })

  test('readConfig reports a host-validated config as already validated', () => {
    // The host's `Config` output is the only source of a live reference, and the
    // resolver relies on that to skip a redundant validation per tool call.
    assert.equal(readConfig(Config({})).hostValidated, true)
    assert.equal(readConfig({ tools: {} }).hostValidated, false)
    // A config with only some nodes live is not treated as validated.
    assert.equal(readConfig({ tools: liveNode(), ownership: {} }).hostValidated, false)
  })

  test('resolving reads every node again, so a commit is visible immediately', () => {
    const config = liveConfig()

    assert.equal(resolveSettings(config).tools[ToolName.SessionList].limit, DEFAULT_LIST_LIMIT)

    config.tools.commit({ session_list: { limit: 5, scope: 'owned' } })
    config.ownership.commit({ record: false })
    config.filters.commit({ denySessions: ['s2'] })
    config.permission.commit({ defaultPreset: 'read-only' })

    const updated = resolveSettings(config)
    assert.equal(updated.tools[ToolName.SessionList].limit, 5)
    assert.equal(updated.tools[ToolName.SessionList].scope, 'owned')
    assert.deepEqual(updated.ownership, { record: false })
    assert.deepEqual(updated.filters.denySessions, ['s2'])
    assert.deepEqual(updated.permission, { inherit: true, defaultPreset: 'read-only' })

    // A resolved result is a frozen snapshot: it does not change under the caller.
    config.tools.commit({ session_list: { limit: 9 } })
    assert.equal(updated.tools[ToolName.SessionList].limit, 5)
    assert.equal(resolveSettings(config).tools[ToolName.SessionList].limit, 9)
  })

  test('the host-validated config resolves like the raw profile config', () => {
    // `Config` is the real volatile schema: this is the equivalence the whole
    // reading layer rests on — the host's references and a plain object must
    // resolve to the same settings, or tests would prove nothing about the host.
    const rawConfigs: readonly (Record<string, unknown> | undefined)[] = [
      undefined,
      {},
      { tools: { session_list: { scope: 'owned', limit: 5 } } },
      { tools: { session_search: { limit: 7 }, session_update: { allowSelf: false } } },
      { ownership: { record: false } },
      { filters: { denySessions: ['s1'], allowWorkspaces: ['Alpha'] } },
      { permission: { inherit: false, defaultPreset: 'read-only' } },
    ]

    for (const raw of rawConfigs) {
      const label = JSON.stringify(raw) ?? 'undefined'
      assert.deepEqual(resolveSettings(raw), resolveSettings(Config(raw)), label)
    }
  })

  test('a tool applies the policy current when it runs, not when it mounted', async () => {
    const config = liveConfig()
    const { ctx, delivered } = sendContext()
    const readSettings: SettingsReader = () => resolveSettings(config)
    const send = createTools(ctx, readSettings).find((tool) => tool.name === ToolName.SessionSend)
    assert.ok(send !== undefined, 'session_send must be registered')

    const args = { session_id: 's2', message: 'hello' }
    assert.equal(await executeTool(send, args, exec), '已向会话 s2 投递消息（不唤醒）')
    assert.deepEqual(delivered, ['inject'])

    // The settings service writes `confirm: always` while the plugin keeps running.
    config.tools.commit({ session_send: { confirm: 'always' } })
    assert.equal(
      await executeTool(send, args, exec),
      'session-hub: CONFIRM_REQUIRED: session "s2" is not owned by the calling session',
    )
    assert.deepEqual(delivered, ['inject'])

    // ... and clears it again: the same tool instance follows every commit.
    config.tools.commit({ session_send: { confirm: 'never' } })
    assert.equal(await executeTool(send, args, exec), '已向会话 s2 投递消息（不唤醒）')
    assert.deepEqual(delivered, ['inject', 'inject'])
  })

  test('the parameter schema stays fixed even after the policy changes', async () => {
    const config = liveConfig()
    const { ctx } = sendContext()
    const send = createTools(ctx, () => resolveSettings(config)).find(
      (tool) => tool.name === ToolName.SessionSend,
    )
    assert.ok(send !== undefined)
    const propertiesOf = (): Record<string, unknown> =>
      (send.parameters as { readonly properties: Record<string, unknown> }).properties

    assert.equal('confirm' in propertiesOf(), false)

    config.tools.commit({ session_send: { confirm: 'always' } })

    // The host compiled this schema once; a live policy change must not rewrite
    // the tool table the model is currently reading.
    assert.equal('confirm' in propertiesOf(), false)
  })

  test('enabled decides the registration surface once, at mount time', () => {
    const config = liveConfig()
    assert.equal(registeredNames(config).length, Object.values(ToolName).length)

    config.tools.commit({
      session_list: { enabled: false },
      session_send: { enabled: false },
    })

    // The running plugin keeps its tools; disabling them needs a reload.
    assert.deepEqual(
      registeredNames(config),
      Object.values(ToolName).filter(
        (name) => name !== ToolName.SessionList && name !== ToolName.SessionSend,
      ),
    )
  })

  test('the mounted plugin registers only the enabled tools', () => {
    assert.deepEqual(
      registeredNames({ tools: { session_list: { enabled: false } } }),
      Object.values(ToolName).filter((name) => name !== ToolName.SessionList),
    )
    assert.deepEqual(
      registeredNames({
        tools: Object.fromEntries(Object.values(ToolName).map((name) => [name, { enabled: false }])),
      }),
      [],
    )
  })
})
