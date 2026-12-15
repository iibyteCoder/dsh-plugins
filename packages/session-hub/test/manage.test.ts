import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, beforeEach, describe, test } from 'node:test'

import { ownerIndexPath, recordOwner } from '../src/host/owner-index.js'
import type { WorkspaceEntityContract, WorkspaceSummary } from '../src/host/contracts.js'
import { createManageTools } from '../src/tools/manage.js'
import type { HostContext } from '../src/shared/types.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  toolByName as findTool,
  type FakeExec,
} from './helpers/fixtures.js'
import { assertSupportedSchema } from './helpers/schema-guard.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

const callerId = 'caller'

/** Three workspace directories: one the session leaves, one it joins, one it must not. */
const alphaDir = path.resolve('/fixtures/alpha')
const betaDir = path.resolve('/fixtures/beta')
const gammaDir = path.resolve('/fixtures/gamma')

/** The old "non-owned confirm policy" behaviour, now expressed as a confirm policy. */
const OWNED_POLICY = { confirm: 'non-owned' } as const

/** The old "never confirm policy" behaviour, now expressed as a confirm policy. */
const PERMISSIVE_POLICY = { confirm: 'never' } as const

const catalog = {
  default: { provider: 'p1', model: 'model-a' },
  routableProviders: ['p1', 'p2'],
  groups: [
    {
      id: 'p1',
      name: 'Provider One',
      models: [
        { id: 'model-a', name: 'Model A' },
        { id: 'shared', name: 'Shared Model' },
      ],
    },
    {
      id: 'p2',
      name: 'Provider Two',
      models: [
        { id: 'model-b', name: 'Model B' },
        { id: 'shared', name: 'Shared Model' },
      ],
    },
  ],
  failures: [],
}

interface ManageCalls {
  rename: unknown[]
  selectModel: unknown[]
  /** How often the model catalog was read for a model-without-provider lookup. */
  catalog: number
  archiveSession: unknown[]
  unarchiveSession: unknown[]
  /** One recorded `/permission <preset>` execution. */
  execute: ExecuteCall[]
  /** One recorded workspace attach, by workspace id. */
  attach: WorkspaceCall[]
  /** One recorded workspace detach, by workspace id. */
  detach: WorkspaceCall[]
}

/** One recorded workspace membership mutation. */
interface WorkspaceCall {
  readonly workspace: string
  readonly sessionId: string
}

/** One `/permission <preset>` execution as the fake command service saw it. */
interface ExecuteCall {
  readonly agent: unknown
  readonly line: string
  readonly args: readonly unknown[]
  readonly signal: unknown
}

/** The permission presets the fake host advertises. */
const permissionCatalog = {
  options: [
    { value: 'read-only', name: 'Read only' },
    { value: 'workspace-write', name: 'Workspace write' },
    { value: 'danger-full-access', name: 'Full access' },
  ],
  defaultOptions: [],
  defaultPreset: 'workspace-write',
}

/** A settled `/permission` command result, as the host normalizes it. */
function commandSuccess(text: string): unknown {
  return { commandId: 'cmd-1', result: { kind: 'success', text } }
}

interface ManageCtxOptions {
  /** What `/permission` settles to; omitted means "no such command". */
  readonly commandResult?: unknown
  /** Services to leave out, to model a profile that does not compose them. */
  readonly without?: readonly string[]
  /** Workspace entities the fake registry lists, in registry order. */
  readonly workspaces?: readonly WorkspaceSummary[]
  /** The cwd the fake session listing reports; defaults to the group the session joins. */
  readonly sessionCwd?: string
}

/**
 * Build one fake workspace entity: a durable record plus the two membership
 * verbs, both recorded and applied to the record's session list.
 */
function createWorkspaceEntity(
  record: WorkspaceSummary,
  calls: ManageCalls,
): WorkspaceEntityContract {
  const id = String(record.id)
  const sessionIds = [...((record.sessionIds as readonly string[] | undefined) ?? [])]
  return {
    id,
    title: record.title,
    path: record.path,
    get sessionIds() {
      return sessionIds
    },
    attachSession: async (sessionId: string) => {
      calls.attach.push({ workspace: id, sessionId })
      if (!sessionIds.includes(sessionId)) sessionIds.unshift(sessionId)
    },
    detachSession: async (sessionId: string) => {
      calls.detach.push({ workspace: id, sessionId })
      const index = sessionIds.indexOf(sessionId)
      if (index !== -1) sessionIds.splice(index, 1)
    },
  }
}

/**
 * Build a manage context.
 *
 * `target` is the session every workspace test updates; the listing reports its
 * cwd because the host path rule compares that cwd with a workspace path. The
 * registry lists real entities, since only entities carry the membership verbs.
 */
function createCtx(options: ManageCtxOptions = {}) {
  const calls: ManageCalls = {
    rename: [],
    selectModel: [],
    catalog: 0,
    archiveSession: [],
    unarchiveSession: [],
    execute: [],
    attach: [],
    detach: [],
  }
  const sessionCwd = options.sessionCwd ?? betaDir
  const workspaces = (options.workspaces ?? []).map((record) =>
    createWorkspaceEntity(record, calls),
  )
  const services = {
    sessionController: {
      list: async (): Promise<unknown> => ({
        items: [{ sessionId: 'target', cwd: sessionCwd }],
      }),
      rename: async (request: unknown): Promise<unknown> => {
        calls.rename.push(request)
        return {}
      },
      selectModel: async (request: unknown): Promise<unknown> => {
        calls.selectModel.push(request)
        return {}
      },
      // A permission change resumes the session when no live agent exists.
      resolveAgent: async (sessionId: string): Promise<unknown> => ({
        agent: { id: `agent-of-${sessionId}` },
      }),
    },
    modelController: {
      catalog: async (): Promise<unknown> => {
        calls.catalog += 1
        return catalog
      },
    },
    workspaceController: {
      archiveSession: async (request: unknown): Promise<unknown> => {
        calls.archiveSession.push(request)
        return {}
      },
      unarchiveSession: async (request: unknown): Promise<unknown> => {
        calls.unarchiveSession.push(request)
        return {}
      },
    },
    workspaceRegistry: { list: () => workspaces },
    permissionPresets: { catalog: () => permissionCatalog },
    commands: {
      execute: async (
        agent: unknown,
        line: string,
        args: readonly unknown[],
        signal: unknown,
      ): Promise<unknown> => {
        calls.execute.push({ agent, line, args, signal })
        return options.commandResult
      },
    },
    agents: { get: () => undefined },
  }

  for (const name of options.without ?? []) Reflect.deleteProperty(services, name)

  return { ctx: serviceContext(services), calls }
}

// The existing authorization tests describe the non-owned confirmation policy;
// permissive tests opt in explicitly so the default of this helper cannot hide
// a regression.
function toolByName(
  ctx: HostContext,
  name: string,
  policy: Readonly<Record<string, unknown>> = OWNED_POLICY,
) {
  return findTool(createManageTools(ctx, fixedSettings(createSettings({ [name]: policy }))), name)
}

function run(
  name: string,
  args: unknown,
  ctx: HostContext,
  policy: Readonly<Record<string, unknown>> = OWNED_POLICY,
  exec: FakeExec = { agent: { id: callerId } },
): Promise<string> {
  return executeTool(toolByName(ctx, name, policy), args, exec)
}

const confirmErrorText = (sessionId: string): string =>
  `session-hub: CONFIRM_REQUIRED: session "${sessionId}" is not owned by the calling session`

const targetNotAllowedText = (sessionId: string): string =>
  `session-hub: TARGET_NOT_ALLOWED: session "${sessionId}" is not owned by the calling session`

const selfCloseErrorText = 'session-hub: SELF_CLOSE_FORBIDDEN: a session cannot close itself'

interface ToolParameters {
  readonly required: readonly string[]
  readonly properties: Record<string, Record<string, unknown>>
}

function parametersOf(tool: ReturnType<typeof findTool>): ToolParameters {
  return tool.parameters as unknown as ToolParameters
}

describe('session_update / close / open', () => {
  const tempHome = createTempHome('session-hub-manage-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.rmSync(ownerIndexPath(), { force: true })
  })

  after(() => {
    removeTempHome(tempHome)
  })

  // --- session_update -------------------------------------------------------

  test('session_update lets the owner rename its session without confirmation', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', title: ' Renamed ' }, ctx)

    assert.equal(text, ['已更新会话 target', '- title: Renamed'].join('\n'))
    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.equal(calls.catalog, 0)
  })

  test('session_update rejects a non-owner without confirmation and applies nothing', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', title: 'Renamed' }, ctx)

    assert.equal(text, confirmErrorText('target'))
    assert.deepEqual(calls.rename, [])
    assert.deepEqual(calls.selectModel, [])
    assert.equal(calls.catalog, 0)
  })

  test('session_update allows a non-owner with confirm: true', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', confirm: true },
      ctx,
    )

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.equal(text, ['已更新会话 target', '- title: Renamed'].join('\n'))
  })

  test('session_update does not accept the string "true" as confirmation', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', confirm: 'true' },
      ctx,
    )

    assert.equal(text, confirmErrorText('target'))
    assert.deepEqual(calls.rename, [])
  })

  test('session_update applies to a session created by another session in never confirm policy', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: ' Renamed ' },
      ctx,
      PERMISSIVE_POLICY,
    )

    assert.equal(text, ['已更新会话 target', '- title: Renamed'].join('\n'))
    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update requires at least one change', async () => {
    await recordOwner('target', callerId)
    const { ctx } = createCtx()

    const text = await run('session_update', { session_id: 'target' }, ctx)

    assert.equal(text, 'session-hub: nothing to update')
  })

  test('session_update requires a session id', async () => {
    const { ctx } = createCtx()

    const text = await run('session_update', {}, ctx)

    assert.equal(text, 'session-hub: session_id is required')
  })

  test('session_update resolves a model through the catalog', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', model: 'model-a' }, ctx)

    assert.equal(calls.catalog, 1)
    assert.deepEqual(calls.selectModel, [{ sessionId: 'target', provider: 'p1', model: 'model-a' }])
    assert.equal(text, ['已更新会话 target', '- model: p1/model-a'].join('\n'))
  })

  test('session_update forwards an explicit provider and reasoning effort', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      {
        session_id: 'target',
        provider: 'p2',
        model: 'model-b',
        reasoning_effort: 'high',
      },
      ctx,
    )

    assert.equal(calls.catalog, 0)
    assert.deepEqual(calls.selectModel, [
      { sessionId: 'target', provider: 'p2', model: 'model-b', reasoningEffort: 'high' },
    ])
    assert.equal(text, ['已更新会话 target', '- model: p2/model-b (high)'].join('\n'))
  })

  test('session_update reports an unknown model', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', model: 'nope' }, ctx)

    assert.equal(text, 'session-hub: model "nope" is not routable')
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update asks for a provider when a model is offered by several', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', model: 'shared' }, ctx)

    assert.equal(
      text,
      'session-hub: model "shared" is offered by multiple providers; pass provider',
    )
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update requires model when only reasoning_effort is given', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', reasoning_effort: 'high' }, ctx)

    assert.equal(text, 'session-hub: reasoning_effort requires model')
    assert.equal(calls.catalog, 0)
  })

  test('session_update requires model when only provider is given', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: 'target', provider: 'p1' }, ctx)

    assert.equal(text, 'session-hub: provider requires model')
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports model catalog failures', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()
    ctx.modelController.catalog = async () => {
      throw new Error('boom')
    }

    const text = await run('session_update', { session_id: 'target', model: 'model-a' }, ctx)

    assert.equal(text, 'session-hub: model catalog unavailable: boom')
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports a profile without a model controller', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ without: ['modelController'] })

    const text = await run('session_update', { session_id: 'target', model: 'model-a' }, ctx)

    assert.equal(
      text,
      'session-hub: model catalog unavailable: modelController service is unavailable in this profile',
    )
    assert.equal(calls.catalog, 0)
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports a catalog payload without provider groups', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()
    ctx.modelController.catalog = async () => undefined

    const text = await run('session_update', { session_id: 'target', model: 'model-a' }, ctx)

    assert.equal(text, 'session-hub: model catalog unavailable: the host returned no provider groups')
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports a malformed provider group list', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()
    ctx.modelController.catalog = async () => ({ groups: 'p1' })

    const text = await run('session_update', { session_id: 'target', model: 'model-a' }, ctx)

    assert.equal(text, 'session-hub: model catalog unavailable: the host returned no provider groups')
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports the title change when the model cannot be resolved', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', model: 'nope' },
      ctx,
    )

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- title: Renamed',
        '- model: 失败（session-hub: model "nope" is not routable）',
      ].join('\n'),
    )
  })

  test('session_update reports selectModel failures without dropping the title change', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()
    ctx.sessionController.selectModel = async (request: unknown) => {
      calls.selectModel.push(request)
      throw new Error('select denied')
    }

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', provider: 'p1', model: 'model-a' },
      ctx,
    )

    assert.equal(
      text,
      ['已更新会话 target（部分失败）', '- title: Renamed', '- model: 失败（select denied）'].join(
        '\n',
      ),
    )
  })

  // --- session_update permission --------------------------------------------

  test('session_update switches the permission preset through /permission', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })

    const text = await run('session_update', { session_id: 'target', permission_preset: 'read-only' }, ctx)

    assert.equal(calls.execute.length, 1)
    assert.equal(calls.execute[0]?.line, '/permission read-only')
    assert.deepEqual(calls.execute[0]?.args, [])
    assert.ok(calls.execute[0]?.signal instanceof AbortSignal)
    assert.deepEqual(calls.rename, [])
    assert.equal(text, ['已更新会话 target', '- permission: read-only'].join('\n'))
  })

  test('session_update rejects an unknown permission preset before any other change', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', permission_preset: 'nope', provider: 'p1', model: 'model-a' },
      ctx,
    )

    assert.equal(
      text,
      'session-hub: unknown preset "nope"；可选项: read-only, workspace-write, danger-full-access',
    )
    assert.deepEqual(calls.execute, [])
    assert.deepEqual(calls.rename, [])
    assert.deepEqual(calls.selectModel, [])
  })

  test('session_update reports both the title and the permission change', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset workspace-write') })

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', permission_preset: 'workspace-write' },
      ctx,
    )

    assert.equal(calls.execute[0]?.line, '/permission workspace-write')
    assert.equal(
      text,
      ['已更新会话 target', '- title: Renamed', '- permission: workspace-write'].join('\n'),
    )
  })

  test('session_update keeps the successful changes when the preset is rejected', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'error', text: 'preset is locked' } },
    })

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', permission_preset: 'read-only' },
      ctx,
    )

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- title: Renamed',
        '- permission: 失败（preset is locked）',
      ].join('\n'),
    )
  })

  test('session_update reports a profile without a command registry', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ without: ['commands'] })

    const text = await run('session_update', { session_id: 'target', permission_preset: 'read-only' }, ctx)

    assert.deepEqual(calls.execute, [])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- permission: 失败（the host offers no /permission command）',
      ].join('\n'),
    )
  })

  test('session_update reports a permission failure when no agent is available', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })
    ctx.sessionController.resolveAgent = async () => ({ error: { message: 'gone' } })

    const text = await run('session_update', { session_id: 'target', permission_preset: 'read-only' }, ctx)

    assert.deepEqual(calls.execute, [])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- permission: 失败（session "target" has no live agent to run a command against）',
      ].join('\n'),
    )
  })

  // --- session_update workspace ---------------------------------------------

  /** The workspace the session leaves behind in the move tests. */
  const alpha: WorkspaceSummary = { id: 'ws-alpha', title: 'alpha', path: alphaDir, sessionIds: ['target'] }
  /** The workspace that owns the session cwd, so the host would accept the attach. */
  const beta: WorkspaceSummary = { id: 'ws-beta', title: 'beta', path: betaDir, sessionIds: [] }
  /** A workspace with another path: the host rejects an attach to it. */
  const gamma: WorkspaceSummary = { id: 'ws-gamma', title: 'gamma', path: gammaDir, sessionIds: [] }

  test('session_update moves a session into another workspace group', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, beta] })

    const text = await run('session_update', { session_id: 'target', workspace: 'beta' }, ctx)

    assert.deepEqual(calls.attach, [{ workspace: 'ws-beta', sessionId: 'target' }])
    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 'target' }])
    assert.equal(
      text,
      ['已更新会话 target', '- workspace: beta（已移出 alpha）'].join('\n'),
    )
  })

  test('session_update reports a workspace the session already belongs to as unchanged', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({
      workspaces: [{ ...alpha, sessionIds: [] }, { ...beta, sessionIds: ['target'] }],
    })

    const text = await run('session_update', { session_id: 'target', workspace: 'ws-beta' }, ctx)

    assert.deepEqual(calls.attach, [])
    assert.deepEqual(calls.detach, [])
    assert.equal(text, ['已更新会话 target', '- workspace: beta（无变化）'].join('\n'))
  })

  test('session_update moves a session out of every workspace group', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, beta] })

    const text = await run('session_update', { session_id: 'target', workspace: '' }, ctx)

    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 'target' }])
    assert.deepEqual(calls.attach, [])
    assert.equal(text, ['已更新会话 target', '- workspace: 已移出分组'].join('\n'))
  })

  test('session_update reports an ungrouped session leaving the groups as unchanged', async () => {
    await recordOwner('target', callerId)
    // Neither workspace registers 'target', so there is nothing to leave.
    const { ctx, calls } = createCtx({ workspaces: [beta, gamma] })

    const text = await run('session_update', { session_id: 'target', workspace: '' }, ctx)

    assert.deepEqual(calls.detach, [])
    assert.deepEqual(calls.attach, [])
    assert.equal(
      text,
      ['已更新会话 target', '- workspace: 本来就不在分组中（无变化）'].join('\n'),
    )
  })

  test('session_update refuses an unknown workspace without touching any group', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, beta] })

    const text = await run('session_update', { session_id: 'target', workspace: 'nope' }, ctx)

    assert.deepEqual(calls.attach, [])
    assert.deepEqual(calls.detach, [])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- workspace: 失败（session-hub: workspace "nope" not found）',
      ].join('\n'),
    )
  })

  test('session_update refuses a workspace whose path is not the session cwd', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, gamma], sessionCwd: alphaDir })

    const text = await run('session_update', { session_id: 'target', workspace: 'gamma' }, ctx)

    assert.deepEqual(calls.attach, [])
    assert.deepEqual(calls.detach, [])
    assert.ok(text.includes(gammaDir), `result must name the workspace path: ${text}`)
    assert.ok(text.includes(alphaDir), `result must name the session cwd: ${text}`)
    assert.match(text, /- workspace: 失败（session-hub: workspace path "/)
  })

  test('session_update refuses a workspace when the profile has no registry', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ without: ['workspaceRegistry'] })

    const text = await run('session_update', { session_id: 'target', workspace: 'beta' }, ctx)

    assert.deepEqual(calls.attach, [])
    assert.deepEqual(calls.detach, [])
    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- workspace: 失败（session-hub: workspace "beta" not found）',
      ].join('\n'),
    )
  })

  test('session_update reports an attach failure without dropping the detach', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, beta] })
    ctx.workspaceRegistry.list()[1]!.attachSession = async () => {
      throw new Error('attach denied')
    }

    const text = await run('session_update', { session_id: 'target', workspace: 'beta' }, ctx)

    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 'target' }])
    assert.equal(
      text,
      ['已更新会话 target（部分失败）', '- workspace: 失败（attach denied）'].join('\n'),
    )
  })

  test('session_update applies a rename and a workspace move together', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({ workspaces: [alpha, beta] })

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', workspace: 'beta' },
      ctx,
    )

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.attach, [{ workspace: 'ws-beta', sessionId: 'target' }])
    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 'target' }])
    assert.equal(
      text,
      ['已更新会话 target', '- title: Renamed', '- workspace: beta（已移出 alpha）'].join('\n'),
    )
  })

  test('session_update treats a workspace argument as a change on its own', async () => {
    await recordOwner('target', callerId)
    const { ctx } = createCtx({ workspaces: [alpha, beta] })

    const text = await run('session_update', { session_id: 'target', workspace: '' }, ctx)

    assert.notEqual(text, 'session-hub: nothing to update')
  })

  // --- session_update result header -----------------------------------------

  // The header is the only line that turns the per-change lines into one
  // verdict. It stays plain when everything landed...
  test('the update header stays plain when every requested change was applied', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx({
      workspaces: [alpha, beta],
      commandResult: commandSuccess('preset read-only'),
    })

    const text = await run(
      'session_update',
      {
        session_id: 'target',
        title: 'Renamed',
        provider: 'p1',
        model: 'model-a',
        permission_preset: 'read-only',
        workspace: 'beta',
      },
      ctx,
    )

    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
    assert.deepEqual(calls.selectModel, [
      { sessionId: 'target', provider: 'p1', model: 'model-a' },
    ])
    assert.deepEqual(calls.execute.map((call) => call.line), ['/permission read-only'])
    assert.deepEqual(calls.attach, [{ workspace: 'ws-beta', sessionId: 'target' }])
    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 'target' }])
    assert.equal(
      text,
      [
        '已更新会话 target',
        '- title: Renamed',
        '- model: p1/model-a',
        '- permission: read-only',
        '- workspace: beta（已移出 alpha）',
      ].join('\n'),
    )
  })

  // ...and says so when anything failed, including the workspace move the real
  // host refuses because the target workspace path is not the session cwd.
  test('a refused workspace move marks the header as partially failed', async () => {
    await recordOwner('target', callerId)
    const { ctx } = createCtx({ workspaces: [alpha, gamma], sessionCwd: alphaDir })

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', workspace: 'gamma' },
      ctx,
    )

    assert.match(text, /^已更新会话 target（部分失败）$/m)
    assert.match(text, /^- title: Renamed$/m)
    assert.match(text, /^- workspace: 失败（session-hub: workspace path "/m)
  })

  // Every failed change keeps its own line under the one partial header.
  test('an update whose every change failed still lists each failure', async () => {
    await recordOwner('target', callerId)
    const { ctx } = createCtx({
      commandResult: { commandId: 'cmd-1', result: { kind: 'error', text: 'preset is locked' } },
    })
    ctx.sessionController.rename = async (): Promise<unknown> => {
      throw new Error('rename denied')
    }

    const text = await run(
      'session_update',
      {
        session_id: 'target',
        title: 'Renamed',
        model: 'nope',
        permission_preset: 'read-only',
      },
      ctx,
    )

    assert.equal(
      text,
      [
        '已更新会话 target（部分失败）',
        '- title: 设置失败（rename denied）',
        '- model: 失败（session-hub: model "nope" is not routable）',
        '- permission: 失败（preset is locked）',
      ].join('\n'),
    )
  })

  // --- session_close --------------------------------------------------------

  test('session_close closes a session created by the caller without confirmation', async () => {
    await recordOwner('child', callerId)
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: 'child' }, ctx)

    assert.deepEqual(calls.archiveSession, [{ sessionId: 'child', stopActivity: true }])
    assert.equal(text, '已关闭会话 child（已归档，可用 session_open 恢复）')
  })

  test('session_close refuses to close the calling session in non-owned confirm policy', async () => {
    await recordOwner(callerId, 'creator')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: callerId }, ctx)

    assert.equal(text, selfCloseErrorText)
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_close has no confirm escape hatch for self-close in non-owned confirm policy', async () => {
    await recordOwner(callerId, 'creator')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: callerId, confirm: true }, ctx)

    assert.equal(text, selfCloseErrorText)
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_close does not accept the string "true" as confirmation', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: 'target', confirm: 'true' }, ctx)

    assert.equal(text, confirmErrorText('target'))
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_close requires confirmation for a session created by another session', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: 'target' }, ctx)

    assert.equal(text, confirmErrorText('target'))
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_close survives a missing workspaceController', async () => {
    await recordOwner('child', callerId)
    const { ctx } = createCtx()
    Reflect.deleteProperty(ctx, 'workspaceController')

    const text = await run('session_close', { session_id: 'child' }, ctx)

    assert.equal(text, 'session-hub: workspaceController service is unavailable in this profile')
  })

  test('session_close wraps archive failures', async () => {
    await recordOwner('child', callerId)
    const { ctx } = createCtx()
    ctx.workspaceController.archiveSession = async () => {
      throw new Error('boom')
    }

    const text = await run('session_close', { session_id: 'child' }, ctx)

    assert.equal(text, 'session-hub: close failed: boom')
  })

  test('session_close requires a session id', async () => {
    const { ctx } = createCtx()

    const text = await run('session_close', {}, ctx)

    assert.equal(text, 'session-hub: session_id is required')
  })

  test('session_close archives any session in never confirm policy', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: 'target' }, ctx, PERMISSIVE_POLICY)

    assert.deepEqual(calls.archiveSession, [{ sessionId: 'target', stopActivity: true }])
    assert.equal(text, '已关闭会话 target（已归档，可用 session_open 恢复）')
  })

  test('session_close refuses to close the calling session in never confirm policy', async () => {
    await recordOwner(callerId, 'creator')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: callerId }, ctx, PERMISSIVE_POLICY)

    assert.equal(text, selfCloseErrorText)
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_close has no confirm escape hatch for self-close in never confirm policy', async () => {
    await recordOwner(callerId, 'creator')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_close',
      { session_id: callerId, confirm: true },
      ctx,
      PERMISSIVE_POLICY,
    )

    assert.equal(text, selfCloseErrorText)
    assert.deepEqual(calls.archiveSession, [])
  })

  // --- session_open ---------------------------------------------------------

  test('session_open unarchives the session without confirmation', async () => {
    const { ctx, calls } = createCtx()

    const text = await run('session_open', { session_id: 'archived' }, ctx, PERMISSIVE_POLICY)

    assert.deepEqual(calls.unarchiveSession, [{ sessionId: 'archived' }])
    assert.equal(text, '已恢复会话 archived')
  })

  test('session_open is idempotent', async () => {
    const { ctx, calls } = createCtx()

    const first = await run('session_open', { session_id: 'archived' }, ctx, PERMISSIVE_POLICY)
    const second = await run('session_open', { session_id: 'archived' }, ctx, PERMISSIVE_POLICY)

    assert.equal(first, '已恢复会话 archived')
    assert.equal(second, '已恢复会话 archived')
    assert.deepEqual(calls.unarchiveSession, [
      { sessionId: 'archived' },
      { sessionId: 'archived' },
    ])
  })

  test('session_open reports a missing workspaceController', async () => {
    const { ctx } = createCtx()
    Reflect.deleteProperty(ctx, 'workspaceController')

    const text = await run('session_open', { session_id: 'archived' }, ctx, PERMISSIVE_POLICY)

    assert.equal(text, 'session-hub: workspaceController service is unavailable in this profile')
  })

  test('session_open wraps unarchive failures', async () => {
    const { ctx } = createCtx()
    ctx.workspaceController.unarchiveSession = async () => {
      throw new Error('boom')
    }

    const text = await run('session_open', { session_id: 'archived' }, ctx, PERMISSIVE_POLICY)

    assert.equal(text, 'session-hub: open failed: boom')
  })

  test('session_open requires a session id', async () => {
    const { ctx } = createCtx()

    const text = await run('session_open', {}, ctx, PERMISSIVE_POLICY)

    assert.equal(text, 'session-hub: session_id is required')
  })

  // --- policy ---------------------------------------------------------------

  test('targets "owned" rejects a non-owner even with confirm: true', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', confirm: true },
      ctx,
      { targets: 'owned' },
    )

    assert.equal(text, targetNotAllowedText('target'))
    assert.deepEqual(calls.rename, [])
  })

  test('targets "owned" allows the owner', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed' },
      ctx,
      { targets: 'owned' },
    )

    assert.equal(text, ['已更新会话 target', '- title: Renamed'].join('\n'))
    assert.deepEqual(calls.rename, [{ sessionId: 'target', title: 'Renamed' }])
  })

  test('confirm "always" requires confirmation even for the owner', async () => {
    await recordOwner('target', callerId)
    const { ctx, calls } = createCtx()

    const denied = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed' },
      ctx,
      { confirm: 'always' },
    )
    assert.equal(denied, confirmErrorText('target'))
    assert.deepEqual(calls.rename, [])

    const allowed = await run(
      'session_update',
      { session_id: 'target', title: 'Renamed', confirm: true },
      ctx,
      { confirm: 'always' },
    )
    assert.equal(allowed, ['已更新会话 target', '- title: Renamed'].join('\n'))
  })

  test('session_update allowSelf: false rejects updating the caller', async () => {
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_update',
      { session_id: callerId, title: 'Renamed' },
      ctx,
      { allowSelf: false },
    )

    assert.equal(text, 'session-hub: SELF_TARGET: a session cannot update itself')
    assert.deepEqual(calls.rename, [])
  })

  test('session_update allows updating the caller by default', async () => {
    const { ctx, calls } = createCtx()

    const text = await run('session_update', { session_id: callerId, title: 'Renamed' }, ctx, {})

    assert.equal(text, ['已更新会话 caller', '- title: Renamed'].join('\n'))
    assert.deepEqual(calls.rename, [{ sessionId: callerId, title: 'Renamed' }])
  })

  test('session_close allowSelf: true allows closing the caller', async () => {
    await recordOwner(callerId, 'creator')
    const { ctx, calls } = createCtx()

    const text = await run(
      'session_close',
      { session_id: callerId },
      ctx,
      { allowSelf: true },
    )

    assert.equal(text, '已关闭会话 caller（已归档，可用 session_open 恢复）')
    assert.deepEqual(calls.archiveSession, [{ sessionId: callerId, stopActivity: true }])
  })

  test('session_close targets "owned" rejects a session created by another session', async () => {
    await recordOwner('target', 'other')
    const { ctx, calls } = createCtx()

    const text = await run('session_close', { session_id: 'target' }, ctx, { targets: 'owned' })

    assert.equal(text, targetNotAllowedText('target'))
    assert.deepEqual(calls.archiveSession, [])
  })

  test('session_open enforces its own targets and confirm policy', async () => {
    await recordOwner('archived', 'other')

    const targetDenied = await run(
      'session_open',
      { session_id: 'archived' },
      createCtx().ctx,
      { targets: 'owned' },
    )
    assert.equal(targetDenied, targetNotAllowedText('archived'))

    const confirmDenied = await run(
      'session_open',
      { session_id: 'archived' },
      createCtx().ctx,
      { confirm: 'always' },
    )
    assert.equal(confirmDenied, confirmErrorText('archived'))

    const { ctx, calls } = createCtx()
    const allowed = await run(
      'session_open',
      { session_id: 'archived', confirm: true },
      ctx,
      { confirm: 'always' },
    )
    assert.equal(allowed, '已恢复会话 archived')
    assert.deepEqual(calls.unarchiveSession, [{ sessionId: 'archived' }])
  })

  // --- schemas --------------------------------------------------------------

  test('manage tool schemas stay within the supported keyword subset for every policy', () => {
    const { ctx } = createCtx()
    const variants = [
      createSettings(),
      createSettings({
        session_update: { confirm: 'non-owned', targets: 'owned' },
        session_close: { confirm: 'always' },
        session_open: { confirm: 'non-owned' },
      }),
    ]

    for (const settings of variants) {
      for (const tool of createManageTools(ctx, fixedSettings(settings))) {
        const label = tool.name
        assertSupportedSchema(tool.parameters, `${label}.parameters`)
        assertSupportedSchema(tool.output.schema, `${label}.output.schema`)
        for (const [name, schema] of Object.entries(parametersOf(tool).properties)) {
          assert.equal('minimum' in schema, false, `${label}.${name}: "minimum" is not supported`)
          assert.equal('maximum' in schema, false, `${label}.${name}: "maximum" is not supported`)
        }
      }
    }
  })

  test('the default manage schemas omit confirm', () => {
    const { ctx } = createCtx()
    const update = parametersOf(toolByName(ctx, 'session_update', {}))
    const close = parametersOf(toolByName(ctx, 'session_close', {}))
    const open = parametersOf(toolByName(ctx, 'session_open', {}))

    assert.deepEqual(update.required, ['session_id'])
    assert.deepEqual(close.required, ['session_id'])
    assert.deepEqual(open.required, ['session_id'])
    assert.equal('confirm' in update.properties, false)
    assert.equal('confirm' in close.properties, false)
    assert.equal('confirm' in open.properties, false)
  })

  test('a non-owned or always confirm policy declares confirm as a boolean', () => {
    const { ctx } = createCtx()
    const update = parametersOf(toolByName(ctx, 'session_update', { confirm: 'non-owned' }))
    const close = parametersOf(toolByName(ctx, 'session_close', { confirm: 'always' }))
    const open = parametersOf(toolByName(ctx, 'session_open', { confirm: 'always' }))

    assert.deepEqual(update.required, ['session_id'])
    assert.deepEqual(close.required, ['session_id'])
    assert.deepEqual(open.required, ['session_id'])
    assert.equal(update.properties.confirm?.type, 'boolean')
    assert.equal(close.properties.confirm?.type, 'boolean')
    assert.equal(open.properties.confirm?.type, 'boolean')
  })
})
