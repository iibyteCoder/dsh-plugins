/**
 * The permission-preset layers, tested without a tool in the middle.
 *
 * `domain/permission.ts` owns the priority rule; `host/permission.ts` owns the
 * two host reads (current preset, catalog) and the one host write (the
 * `/permission` command). Driving them directly keeps the rule and the host
 * contract reviewable independently of `session_create`/`session_update`.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  permissionOutcome,
  rejectedPermissionOutcome,
  resolvePermissionSource,
  unknownPresetMessage,
} from '../src/domain/permission.js'
import {
  applyPermissionPreset,
  currentPresetOf,
  isKnownPreset,
  readPermissionCatalog,
  type PermissionCatalog,
} from '../src/host/permission.js'
import type { SessionSummary } from '../src/host/contracts.js'
import { PermissionSource } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import { serviceContext } from './helpers/fixtures.js'

const catalog: PermissionCatalog = {
  options: [
    { value: 'read-only', name: 'Read only' },
    { value: 'workspace-write', name: 'Workspace write', description: 'Edit the working directory' },
    { value: 'danger-full-access', name: 'Full access' },
  ],
  defaultPreset: 'workspace-write',
}

/** The raw payload a host `permissionPresets.catalog()` call returns. */
const rawCatalog = {
  options: [
    { value: 'read-only', name: 'Read only' },
    { value: 'auto' },
    { value: '  ' },
    { name: 'No value' },
    null,
  ],
  defaultOptions: [{ value: 'read-only', name: 'Read only' }],
  defaultPreset: 'read-only',
}

/** One recorded `/permission` execution. */
interface ExecuteCall {
  readonly agent: unknown
  readonly line: string
  readonly args: readonly unknown[]
  readonly signal: unknown
}

interface HostCtxOptions {
  /** What `/permission` settles to; omitted means "no such command". */
  readonly commandResult?: unknown
  /** A thrown error instead of a settled result. */
  readonly commandThrows?: Error
  /** The live agent the registry reports; `undefined` means "not loaded". */
  readonly liveAgent?: unknown
  /** The controller's answer when no live agent exists. */
  readonly resolved?: unknown
  /** Raw catalog payload; omitted means "the host reports the full catalog". */
  readonly catalog?: unknown
  /** Whether the catalog read throws. */
  readonly catalogThrows?: boolean
  /** Services to leave out, to model a profile that does not compose them. */
  readonly without?: readonly string[]
}

function createCtx(options: HostCtxOptions = {}) {
  const calls: { execute: ExecuteCall[]; resolveAgent: string[] } = {
    execute: [],
    resolveAgent: [],
  }
  const services = {
    permissionPresets: {
      catalog: (): unknown => {
        if (options.catalogThrows === true) throw new Error('catalog is broken')
        return 'catalog' in options ? options.catalog : rawCatalog
      },
    },
    commands: {
      execute: async (
        agent: unknown,
        line: string,
        args: readonly unknown[],
        signal: unknown,
      ): Promise<unknown> => {
        calls.execute.push({ agent, line, args, signal })
        if (options.commandThrows !== undefined) throw options.commandThrows
        return options.commandResult
      },
    },
    agents: {
      get: (): unknown => options.liveAgent,
    },
    sessionController: {
      resolveAgent: async (sessionId: string): Promise<unknown> => {
        calls.resolveAgent.push(sessionId)
        return 'resolved' in options ? options.resolved : { agent: { id: `agent-of-${sessionId}` } }
      },
    },
  }

  for (const name of options.without ?? []) Reflect.deleteProperty(services, name)

  return { ctx: serviceContext(services) as HostContext, calls }
}

function itemWith(projections: NonNullable<SessionSummary['projections']>): SessionSummary {
  return { sessionId: 's1', projections }
}

describe('permission resolution', () => {
  test('an explicit preset wins over inheritance, the configured default and nothing', () => {
    const resolution = resolvePermissionSource({
      explicitPreset: 'danger-full-access',
      inherit: true,
      defaultPreset: 'workspace-write',
      creatorPreset: 'read-only',
    })

    assert.deepEqual(resolution, {
      source: PermissionSource.Explicit,
      preset: 'danger-full-access',
    })
  })

  test('inheritance wins over the configured default', () => {
    const resolution = resolvePermissionSource({
      explicitPreset: '',
      inherit: true,
      defaultPreset: 'workspace-write',
      creatorPreset: 'read-only',
    })

    assert.deepEqual(resolution, { source: PermissionSource.Inherited, preset: 'read-only' })
  })

  test('the configured default is used when inheritance is off', () => {
    const resolution = resolvePermissionSource({
      explicitPreset: '',
      inherit: false,
      defaultPreset: 'workspace-write',
      creatorPreset: 'read-only',
    })

    assert.deepEqual(resolution, { source: PermissionSource.Default, preset: 'workspace-write' })
  })

  test('the configured default is used when the creator preset is unreadable', () => {
    const resolution = resolvePermissionSource({
      explicitPreset: '',
      inherit: true,
      defaultPreset: 'workspace-write',
      creatorPreset: '',
    })

    assert.deepEqual(resolution, { source: PermissionSource.Default, preset: 'workspace-write' })
  })

  test('nothing applies when no rule matches', () => {
    const resolution = resolvePermissionSource({
      explicitPreset: '',
      inherit: true,
      defaultPreset: '',
      creatorPreset: '',
    })

    assert.deepEqual(resolution, { source: PermissionSource.Unspecified, preset: '' })
  })

  test('the unknown-preset message lists the options of the profile', () => {
    assert.equal(
      unknownPresetMessage(catalog, 'nope'),
      'unknown preset "nope"；可选项: read-only, workspace-write, danger-full-access',
    )
  })

  test('the unknown-preset message says the catalog is unreadable', () => {
    assert.equal(
      unknownPresetMessage(undefined, 'nope'),
      'unknown preset "nope"（无法读取宿主的权限预设目录）',
    )
  })

  test('a successful apply keeps the decision source', () => {
    const outcome = permissionOutcome(
      { source: PermissionSource.Inherited, preset: 'read-only' },
      { ok: true, message: 'preset read-only' },
    )

    assert.deepEqual(outcome, {
      source: PermissionSource.Inherited,
      preset: 'read-only',
      applied: true,
    })
  })

  test('a failed apply keeps the preset and the reason', () => {
    const outcome = permissionOutcome(
      { source: PermissionSource.Default, preset: 'read-only' },
      { ok: false, message: 'nope' },
    )

    assert.deepEqual(outcome, {
      source: PermissionSource.Default,
      preset: 'read-only',
      applied: false,
      error: 'nope',
    })
  })

  test('a rejected request is reported as an explicit failure', () => {
    assert.deepEqual(rejectedPermissionOutcome('nope', 'unknown preset "nope"'), {
      source: PermissionSource.Explicit,
      preset: 'nope',
      applied: false,
      error: 'unknown preset "nope"',
    })
  })
})

describe('permission host reads', () => {
  test('the catalog is normalized to the selectable names', () => {
    const read = readPermissionCatalog(createCtx().ctx)

    assert.deepEqual(read, {
      options: [
        { value: 'read-only', name: 'Read only' },
        { value: 'auto', name: 'auto' },
      ],
      defaultPreset: 'read-only',
    })
  })

  test('the catalog keeps a description when the host supplies one', () => {
    const read = readPermissionCatalog(createCtx({ catalog }).ctx)

    assert.deepEqual(read?.options[1], {
      value: 'workspace-write',
      name: 'Workspace write',
      description: 'Edit the working directory',
    })
    assert.equal(read?.defaultPreset, 'workspace-write')
  })

  test('a missing catalog service reads as "unknown"', () => {
    assert.equal(readPermissionCatalog(createCtx({ without: ['permissionPresets'] }).ctx), undefined)
  })

  test('a throwing catalog reads as "unknown"', () => {
    assert.equal(readPermissionCatalog(createCtx({ catalogThrows: true }).ctx), undefined)
  })

  test('a malformed catalog payload reads as an empty catalog', () => {
    assert.deepEqual(readPermissionCatalog(createCtx({ catalog: 'nope' }).ctx), {
      options: [],
      defaultPreset: '',
    })
  })

  test('the current preset comes from the permissions projection', () => {
    assert.equal(
      currentPresetOf(itemWith({ values: { permissions: { currentValue: 'read-only' } } })),
      'read-only',
    )
  })

  test('a missing, malformed or non-string projection has no preset', () => {
    assert.equal(currentPresetOf({ sessionId: 's1' }), '')
    assert.equal(currentPresetOf(itemWith({ values: {} })), '')
    assert.equal(currentPresetOf(itemWith({ values: { permissions: {} } })), '')
    assert.equal(currentPresetOf(itemWith({ values: { permissions: { currentValue: 42 } } })), '')
    assert.equal(currentPresetOf(itemWith({ values: { permissions: { currentValue: '  ' } } })), '')
  })

  test('a preset is known only when the catalog advertises it', () => {
    assert.equal(isKnownPreset(catalog, 'read-only'), true)
    assert.equal(isKnownPreset(catalog, 'nope'), false)
    assert.equal(isKnownPreset(catalog, ''), false)
    assert.equal(isKnownPreset(undefined, 'read-only'), false)
  })
})

describe('permission apply', () => {
  test('a successful /permission run reports the host text', async () => {
    const { ctx, calls } = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'success', text: 'preset read-only' } },
    })

    const result = await applyPermissionPreset(ctx, 's1', 'read-only')

    assert.deepEqual(result, { ok: true, message: 'preset read-only' })
    assert.equal(calls.execute.length, 1)
    assert.equal(calls.execute[0]?.line, '/permission read-only')
    assert.deepEqual(calls.execute[0]?.args, [])
    // No live agent: the controller resumes the session, as the host UI does.
    assert.deepEqual(calls.resolveAgent, ['s1'])
    assert.deepEqual(calls.execute[0]?.agent, { id: 'agent-of-s1' })
  })

  test('a live agent is used without resuming the session', async () => {
    const liveAgent = { id: 'live-agent' }
    const { ctx, calls } = createCtx({
      liveAgent,
      commandResult: { commandId: 'cmd-1', result: { kind: 'success', text: 'preset read-only' } },
    })

    await applyPermissionPreset(ctx, 's1', 'read-only')

    assert.deepEqual(calls.resolveAgent, [])
    assert.equal(calls.execute[0]?.agent, liveAgent)
  })

  test('the caller signal is forwarded, and a missing one is replaced', async () => {
    const controller = new AbortController()
    const withSignal = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'success', text: '' } },
    })

    await applyPermissionPreset(withSignal.ctx, 's1', 'read-only', controller.signal)
    assert.equal(withSignal.calls.execute[0]?.signal, controller.signal)

    const withoutSignal = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'success', text: '' } },
    })
    await applyPermissionPreset(withoutSignal.ctx, 's1', 'read-only')
    assert.ok(withoutSignal.calls.execute[0]?.signal instanceof AbortSignal)
  })

  test('an error result is reported with the host text', async () => {
    const { ctx } = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'error', text: 'unknown preset "read-only"' } },
    })

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'unknown preset "read-only"',
    })
  })

  test('an unresolvable command line is reported as a missing command', async () => {
    const { ctx, calls } = createCtx()

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'the host offers no /permission command',
    })
    assert.equal(calls.execute.length, 1)
  })

  test('a profile without the command registry cannot switch presets', async () => {
    const { ctx, calls } = createCtx({ without: ['commands'] })

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'the host offers no /permission command',
    })
    assert.deepEqual(calls.execute, [])
  })

  test('a session with no agent at all is reported instead of thrown', async () => {
    const { ctx, calls } = createCtx({ resolved: { error: { message: 'gone' } } })

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'session "s1" has no live agent to run a command against',
    })
    assert.deepEqual(calls.execute, [])
  })

  test('a profile without the agent services still reports "no agent"', async () => {
    const { ctx } = createCtx({ without: ['agents', 'sessionController'] })

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'session "s1" has no live agent to run a command against',
    })
  })

  test('a throwing command is reported, not thrown', async () => {
    const { ctx } = createCtx({ commandThrows: new Error('command plumbing is broken') })

    assert.deepEqual(await applyPermissionPreset(ctx, 's1', 'read-only'), {
      ok: false,
      message: 'command plumbing is broken',
    })
  })
})
