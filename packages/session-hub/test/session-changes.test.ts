/**
 * The shared change pipeline, tested without a tool in the middle.
 *
 * `domain/session-changes.ts` owns one rule: apply every requested change, keep
 * the failure of one change to itself, and report all three outcomes. The tools
 * only decide *which* changes a call means, so the rule is exercised here once —
 * plus an end-to-end check that `session_create` and `session_update` really
 * render the same change through the same code.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, beforeEach, describe, test } from 'node:test'

import type { SessionController } from '../src/host/contracts.js'
import { ownerIndexPath, recordOwner } from '../src/host/owner-index.js'
import { applySessionChanges } from '../src/domain/session-changes.js'
import { ChangeKind, PermissionSource, ToolName } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import { createSessionCreateTool } from '../src/tools/create.js'
import { createManageTools } from '../src/tools/manage.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  toolByName,
  type FakeExec,
} from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

/** One recorded `/permission` execution. */
interface ExecuteCall {
  readonly line: string
  readonly args: readonly unknown[]
  readonly signal: unknown
}

/** What the pipeline asked the fake controller to do. */
interface PipelineCalls {
  readonly rename: unknown[]
  readonly selectModel: unknown[]
  readonly execute: ExecuteCall[]
}

interface PipelineOptions {
  /** What `/permission` settles to; omitted means "no such command". */
  readonly commandResult?: unknown
  /** Services to leave out, to model a profile that does not compose them. */
  readonly without?: readonly string[]
}

function createPipelineCtx(options: PipelineOptions = {}) {
  const calls: PipelineCalls = { rename: [], selectModel: [], execute: [] }
  const services = {
    agents: { get: (): unknown => ({ id: 'live-agent' }) },
    commands: {
      execute: async (
        _agent: unknown,
        line: string,
        args: readonly unknown[],
        signal: unknown,
      ): Promise<unknown> => {
        calls.execute.push({ line, args, signal })
        return options.commandResult
      },
    },
  }

  for (const name of options.without ?? []) Reflect.deleteProperty(services, name)

  return { ctx: serviceContext(services) as HostContext, calls }
}

/** A host session controller that records every mutation it receives. */
function fakeController(
  calls: PipelineCalls,
  overrides: Partial<SessionController> = {},
): SessionController {
  return {
    list: async () => ({ items: [] }),
    create: async () => ({ sessionId: 'new-session' }),
    rename: async (request) => {
      calls.rename.push(request)
      return {}
    },
    selectModel: async (request) => {
      calls.selectModel.push(request)
      return {}
    },
    modelCatalog: async () => ({ groups: [] }),
    resolveAgent: async () => undefined,
    ...overrides,
  }
}

/** A settled `/permission` command result, as the host normalizes it. */
function commandSuccess(text: string): unknown {
  return { commandId: 'cmd-1', result: { kind: 'success', text } }
}

describe('session changes', () => {
  test('a title-only plan skips the changes nobody asked for', async () => {
    const { ctx, calls } = createPipelineCtx()

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: 'Renamed',
      model: null,
      permission: null,
    })

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [])
    assert.deepEqual(calls.execute, [])
    assert.deepEqual(outcome.title, { kind: ChangeKind.Applied, value: 'Renamed' })
    assert.deepEqual(outcome.model, { kind: ChangeKind.Skipped })
    assert.equal(outcome.permission, undefined)
  })

  test('a plan with all three changes applies every one of them', async () => {
    const { ctx, calls } = createPipelineCtx({
      commandResult: commandSuccess('preset read-only'),
    })

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: 'Renamed',
      model: { selection: { provider: 'p1', model: 'model-a', reasoningEffort: 'high' } },
      permission: { source: PermissionSource.Explicit, preset: 'read-only' },
    })

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [
      { sessionId: 'target', provider: 'p1', model: 'model-a', reasoningEffort: 'high' },
    ])
    assert.deepEqual(calls.execute.map((call) => call.line), ['/permission read-only'])
    assert.ok(calls.execute[0]?.signal instanceof AbortSignal)
    assert.deepEqual(outcome.title, { kind: ChangeKind.Applied, value: 'Renamed' })
    assert.deepEqual(outcome.model, {
      kind: ChangeKind.Applied,
      value: { provider: 'p1', model: 'model-a', reasoningEffort: 'high' },
    })
    assert.deepEqual(outcome.permission, {
      source: PermissionSource.Explicit,
      preset: 'read-only',
      applied: true,
    })
  })

  test('an unresolvable model is reported next to the applied title', async () => {
    const { ctx, calls } = createPipelineCtx()

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: 'Renamed',
      model: { error: 'session-hub: model "nope" is not routable' },
      permission: null,
    })

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [])
    assert.deepEqual(outcome.title, { kind: ChangeKind.Applied, value: 'Renamed' })
    assert.deepEqual(outcome.model, {
      kind: ChangeKind.Failed,
      error: 'session-hub: model "nope" is not routable',
    })
    assert.equal(outcome.permission, undefined)
  })

  test('a failed rename does not stop the model and permission changes', async () => {
    const { ctx, calls } = createPipelineCtx({
      commandResult: commandSuccess('preset read-only'),
    })
    const controller = fakeController(calls, {
      rename: async () => {
        throw new Error('rename denied')
      },
    })

    const outcome = await applySessionChanges(ctx, controller, 'target', {
      title: 'Renamed',
      model: { selection: { provider: 'p1', model: 'model-a' } },
      permission: { source: PermissionSource.Default, preset: 'read-only' },
    })

    assert.deepEqual(calls.selectModel, [{ sessionId: 'target', provider: 'p1', model: 'model-a' }])
    assert.equal(calls.execute.length, 1)
    assert.deepEqual(outcome.title, { kind: ChangeKind.Failed, error: 'rename denied' })
    assert.deepEqual(outcome.model, {
      kind: ChangeKind.Applied,
      value: { provider: 'p1', model: 'model-a' },
    })
    assert.equal(outcome.permission?.applied, true)
  })

  test('a rejected preset keeps the title and model outcomes', async () => {
    const { ctx, calls } = createPipelineCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'error', text: 'preset is locked' } },
    })

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: 'Renamed',
      model: { selection: { provider: 'p1', model: 'model-a' } },
      permission: { source: PermissionSource.Explicit, preset: 'read-only' },
    })

    assert.deepEqual(outcome.title, { kind: ChangeKind.Applied, value: 'Renamed' })
    assert.deepEqual(outcome.model, {
      kind: ChangeKind.Applied,
      value: { provider: 'p1', model: 'model-a' },
    })
    assert.deepEqual(outcome.permission, {
      source: PermissionSource.Explicit,
      preset: 'read-only',
      applied: false,
      error: 'preset is locked',
    })
  })

  test('a missing /permission command is a failed change, not a thrown one', async () => {
    const { ctx, calls } = createPipelineCtx({ without: ['commands'] })

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: '',
      model: null,
      permission: { source: PermissionSource.Explicit, preset: 'read-only' },
    })

    assert.deepEqual(calls.rename, [])
    assert.deepEqual(outcome.title, { kind: ChangeKind.Skipped })
    assert.deepEqual(outcome.permission, {
      source: PermissionSource.Explicit,
      preset: 'read-only',
      applied: false,
      error: 'the host offers no /permission command',
    })
  })

  test('a preset the plugin refuses never reaches the host', async () => {
    const { ctx, calls } = createPipelineCtx({ commandResult: commandSuccess('preset nope') })

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: '',
      model: null,
      permission: { preset: 'nope', error: 'unknown preset "nope"' },
    })

    assert.deepEqual(calls.execute, [])
    assert.deepEqual(outcome.permission, {
      source: PermissionSource.Explicit,
      preset: 'nope',
      applied: false,
      error: 'unknown preset "nope"',
    })
  })

  test('an empty plan touches no host method at all', async () => {
    const { ctx, calls } = createPipelineCtx()

    const outcome = await applySessionChanges(ctx, fakeController(calls), 'target', {
      title: '',
      model: null,
      permission: null,
    })

    assert.deepEqual(calls.rename, [])
    assert.deepEqual(calls.selectModel, [])
    assert.deepEqual(calls.execute, [])
    assert.deepEqual(outcome.title, { kind: ChangeKind.Skipped })
    assert.deepEqual(outcome.model, { kind: ChangeKind.Skipped })
    assert.equal(outcome.permission, undefined)
  })
})

/** What the regression host must record for the two tools. */
interface ToolCalls {
  readonly create: unknown[]
  readonly rename: unknown[]
  readonly selectModel: unknown[]
  readonly followup: unknown[]
}

function createToolCtx() {
  const calls: ToolCalls = { create: [], rename: [], selectModel: [], followup: [] }
  // The host's followup/steer are synchronous: they enqueue and return void.
  const targetAgent = {
    followup: (message: unknown): void => {
      calls.followup.push(message)
    },
    steer: (): void => undefined,
  }
  const services = {
    sessionController: {
      create: async (request: unknown): Promise<unknown> => {
        calls.create.push(request)
        return { sessionId: 'new-session' }
      },
      rename: async (request: unknown): Promise<unknown> => {
        calls.rename.push(request)
        return {}
      },
      selectModel: async (request: unknown): Promise<unknown> => {
        calls.selectModel.push(request)
        return {}
      },
      list: async (): Promise<unknown> => ({ items: [] }),
      modelCatalog: async (): Promise<unknown> => ({ groups: [] }),
      resolveAgent: async (): Promise<unknown> => ({ agent: targetAgent }),
    },
    workspaceRegistry: { list: (): unknown => [] },
    agents: { get: (): unknown => undefined },
  }

  return { ctx: serviceContext(services) as HostContext, calls }
}

/** The `- title:` / `- model:` lines of a create or update result. */
function changeLinesOf(text: string): readonly string[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('- title:') || line.startsWith('- model:'))
}

describe('one change pipeline, two tools', () => {
  const tempHome = createTempHome('session-hub-changes-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.rmSync(ownerIndexPath(), { force: true })
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('session_create and session_update render identical change lines', async () => {
    const { ctx, calls } = createToolCtx()
    const settings = createSettings({}, { permission: { inherit: false } })
    const exec: FakeExec = { agent: { id: 'caller' } }
    const change = { title: 'Same title', provider: 'p1', model: 'm1' }

    const created = await executeTool(
      createSessionCreateTool(ctx, fixedSettings(settings)),
      { message: 'go', ...change },
      exec,
    )
    assert.deepEqual(changeLinesOf(created), ['- title: Same title', '- model: p1/m1'])

    await recordOwner('new-session', 'caller')
    const updated = await executeTool(
      toolByName(createManageTools(ctx, fixedSettings(settings)), ToolName.SessionUpdate),
      { session_id: 'new-session', ...change },
      exec,
    )

    assert.deepEqual(changeLinesOf(updated), changeLinesOf(created))
    assert.deepEqual(calls.rename, [
      { sessionId: 'new-session', title: 'Same title' },
      { sessionId: 'new-session', title: 'Same title' },
    ])
    assert.deepEqual(calls.selectModel, [
      { sessionId: 'new-session', provider: 'p1', model: 'm1' },
      { sessionId: 'new-session', provider: 'p1', model: 'm1' },
    ])
  })

  test('neither tool applies a change on its own', () => {
    for (const file of ['create', 'manage']) {
      const source = fs.readFileSync(new URL(`../src/tools/${file}.ts`, import.meta.url), 'utf8')
      assert.match(
        source,
        /applySessionChanges\(/,
        `tools/${file}.ts must apply changes through the shared pipeline`,
      )
      assert.doesNotMatch(
        source,
        /controller\.rename\(/,
        `tools/${file}.ts must not apply a rename on its own`,
      )
      assert.doesNotMatch(
        source,
        /controller\.selectModel\(/,
        `tools/${file}.ts must not select a model on its own`,
      )
    }
  })
})
