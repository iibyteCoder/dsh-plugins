import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, beforeEach, describe, test } from 'node:test'

import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import { ownerIndexPath, readOwnerIndex, recordOwner } from '../src/host/owner-index.js'
import { createSessionCreateTool } from '../src/tools/create.js'
import { ToolName } from '../src/shared/enums.js'
import type { AgentMessage, HostContext } from '../src/shared/types.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  type FakeExec,
  type FakeExecAgent,
} from './helpers/fixtures.js'
import { assertSupportedSchema } from './helpers/schema-guard.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

const callerId = 'caller'
const alphaDir = path.resolve('/fixtures/alpha')
const betaDir = path.resolve('/fixtures/beta')
const nestedDir = path.join(alphaDir, 'nested')
const standaloneDir = path.resolve('/fixtures/standalone')

const workspaces = [
  { id: 'ws-alpha', title: 'Alpha Workspace', path: alphaDir },
  { id: 'ws-beta', title: 'Beta Workspace', path: betaDir },
  { id: 'ws-alpha-nested', title: 'Nested Workspace', path: nestedDir },
]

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

interface CreateCalls {
  create: unknown[]
  rename: unknown[]
  selectModel: unknown[]
  /** How often the model catalog was read for a model-without-provider lookup. */
  catalog: number
  resolveAgent: string[]
  followup: AgentMessage[]
  steer: AgentMessage[]
  /** One recorded `/permission` execution. */
  execute: ExecuteCall[]
  /** How often the host listing was read (the creator's preset). */
  list: number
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
    { value: 'workspace-write', name: 'Workspace write', description: 'Edit the working directory' },
    { value: 'danger-full-access', name: 'Full access' },
  ],
  defaultOptions: [],
  defaultPreset: 'workspace-write',
}

/** A settled `/permission` command result, as the host normalizes it. */
function commandSuccess(text: string): unknown {
  return { commandId: 'cmd-1', result: { kind: 'success', text } }
}

interface CreateCtxOptions {
  /** The preset the calling session reports; omitted means "not listable". */
  readonly creatorPreset?: string
  /** What `/permission` settles to; omitted means "no such command". */
  readonly commandResult?: unknown
  /** Services to leave out, to model a profile that does not compose them. */
  readonly without?: readonly string[]
}

function createCtx(options: CreateCtxOptions = {}) {
  const calls: CreateCalls = {
    create: [],
    rename: [],
    selectModel: [],
    catalog: 0,
    resolveAgent: [],
    followup: [],
    steer: [],
    execute: [],
    list: 0,
  }
  // The host's followup/steer are synchronous: they enqueue and return void.
  const targetAgent = {
    followup: (message: AgentMessage): void => {
      calls.followup.push(message)
    },
    steer: (message: AgentMessage): void => {
      calls.steer.push(message)
    },
  }
  const creatorPreset = options.creatorPreset
  const services = {
    sessionController: {
      create: async (request: unknown): Promise<{ readonly sessionId?: string }> => {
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
      resolveAgent: async (sessionId: string): Promise<unknown> => {
        calls.resolveAgent.push(sessionId)
        return { agent: targetAgent }
      },
      // The listing row of the calling session: the only place the creator's
      // permission preset can be read from.
      list: async (): Promise<unknown> => {
        calls.list += 1
        if (creatorPreset === undefined) return { items: [] }
        return {
          items: [
            {
              sessionId: callerId,
              projections: { values: { permissions: { currentValue: creatorPreset } } },
            },
          ],
        }
      },
    },
    modelController: {
      catalog: async (): Promise<unknown> => {
        calls.catalog += 1
        return catalog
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

  return { ctx: serviceContext(services), calls, targetAgent }
}

function execWithCwd(cwd?: string): FakeExec {
  const agent: FakeExecAgent = { id: callerId }
  if (cwd === undefined) return { agent }
  return { agent: { id: callerId, session: { header: { cwd } } } }
}

const defaultExec = execWithCwd()

async function runCreate(
  args: Record<string, unknown>,
  ctx: HostContext = createCtx().ctx,
  exec: FakeExec = defaultExec,
  settings = createSettings(),
): Promise<string> {
  // Every valid create carries the required initial task; tests that exercise
  // the missing-message path call the tool directly.
  return executeTool(
    createSessionCreateTool(ctx, fixedSettings(settings)),
    { message: 'build the thing', ...args },
    exec,
  )
}

describe('session_create', () => {
  const tempHome = createTempHome('control-hub-create-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.rmSync(ownerIndexPath(), { force: true })
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('session_create sends an empty create request for the required task only', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({}, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.equal(calls.followup.length, 1)
    assert.equal(
      text,
      [
        '已创建会话 new-session',
        '- workspace: -',
        '- cwd: -',
        '- agentPreset: -',
        '- owner: self',
        '- started: 已投递初始任务',
      ].join('\n'),
    )
  })

  test('session_create inherits the caller cwd when no workspace owns it', async () => {
    const { ctx, calls } = createCtx()
    const callerCwd = path.join(standaloneDir, 'sub')

    await runCreate({}, ctx, execWithCwd(callerCwd))

    assert.deepEqual(calls.create, [{ cwd: callerCwd }])
  })

  test('session_create attaches the inherited caller cwd to the deepest workspace', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({}, ctx, execWithCwd(path.join(nestedDir, 'src')))

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha-nested' }])
    assert.match(text, /^- workspace: Nested Workspace$/m)
  })

  test('session_create sends an explicit cwd in normalized form', async () => {
    const { ctx, calls } = createCtx()
    const rawCwd = `${standaloneDir.toUpperCase()}${path.sep}`

    const text = await runCreate({ cwd: rawCwd }, ctx)

    assert.deepEqual(calls.create, [{ cwd: standaloneDir.toUpperCase() }])
    assert.match(text, new RegExp(`^- cwd: ${escapeRegExp(standaloneDir.toUpperCase())}$`, 'm'))
  })

  test('session_create sends a cwd equal to a workspace path as that workspaceId', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ cwd: `${alphaDir.toUpperCase()}${path.sep}` }, ctx)

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(text, /^- workspace: Alpha Workspace$/m)
  })

  test('session_create sends a cwd inside a workspace as the deepest workspaceId', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ cwd: path.join(nestedDir, 'src') }, ctx)

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha-nested' }])
    assert.match(text, /^- workspace: Nested Workspace$/m)
  })

  test('session_create keeps a cwd that no workspace owns', async () => {
    const { ctx, calls } = createCtx()
    const cwd = path.join(standaloneDir, 'work')

    const text = await runCreate({ cwd }, ctx)

    assert.deepEqual(calls.create, [{ cwd }])
    assert.match(text, /^- workspace: -$/m)
  })

  test('session_create resolves a workspace by exact id', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ workspace: 'ws-alpha' }, ctx)

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(text, /^- workspace: Alpha Workspace$/m)
    assert.match(text, /^- cwd: -$/m)
  })

  test('session_create resolves a workspace by case-insensitive title', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ workspace: 'alpha workspace' }, ctx)

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(text, /^- workspace: Alpha Workspace$/m)
  })

  test('session_create resolves a workspace by normalized path', async () => {
    const { ctx, calls } = createCtx()

    await runCreate({ workspace: `${alphaDir.toUpperCase()}${path.sep}` }, ctx)

    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
  })

  test('session_create rejects workspace together with cwd', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ workspace: 'ws-alpha', cwd: betaDir }, ctx)

    assert.equal(text, 'control-hub: workspace and cwd are mutually exclusive')
    assert.equal(calls.create.length, 0)
  })

  test('session_create reports an unknown workspace', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ workspace: 'no-such-workspace' }, ctx)

    assert.equal(text, 'control-hub: workspace "no-such-workspace" not found')
    assert.equal(calls.create.length, 0)
  })

  test('session_create renames the new session when a title is given', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ title: 'Build the thing' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.rename, [{ sessionId: 'new-session', title: 'Build the thing' }])
    assert.match(text, /^已创建会话 new-session$/m)
  })

  test('session_create keeps the creation result when rename fails', async () => {
    const { ctx, calls } = createCtx()
    ctx.sessionController.rename = async (request: unknown) => {
      calls.rename.push(request)
      throw new Error('rename denied')
    }

    const text = await runCreate({ title: 'Build the thing' }, ctx)

    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- title: 设置失败（rename denied）$/m)
  })

  test('session_create selects an explicit model after creation', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate(
      { model: 'model-b', provider: 'p2', reasoning_effort: 'low' },
      ctx,
    )

    assert.deepEqual(calls.create, [{}])
    assert.equal(calls.catalog, 0)
    assert.deepEqual(calls.selectModel, [
      { sessionId: 'new-session', provider: 'p2', model: 'model-b', reasoningEffort: 'low' },
    ])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- model: p2\/model-b$/m)
  })

  test('session_create resolves a model through the catalog', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ model: 'model-a' }, ctx)

    assert.equal(calls.catalog, 1)
    assert.deepEqual(calls.selectModel, [{ sessionId: 'new-session', provider: 'p1', model: 'model-a' }])
    assert.match(text, /^- model: p1\/model-a$/m)
  })

  test('session_create appends the model line after the title line', async () => {
    const { ctx } = createCtx()

    const text = await runCreate({ title: 'Build the thing', model: 'model-a', provider: 'p1' }, ctx)

    assert.ok(text.indexOf('- title: Build the thing') < text.indexOf('- model: p1/model-a'))
  })

  test('session_create keeps the session when the model cannot be resolved', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ model: 'nope' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.selectModel, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- model: 失败（control-hub: model "nope" is not routable）$/m)
  })

  test('session_create keeps the session when the profile has no model controller', async () => {
    const { ctx, calls } = createCtx({ without: ['modelController'] })

    const text = await runCreate({ model: 'model-a' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.equal(calls.catalog, 0)
    assert.deepEqual(calls.selectModel, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(
      text,
      /^- model: 失败（control-hub: model catalog unavailable: modelController service is unavailable in this profile）$/m,
    )
  })

  test('session_create keeps the session when the model catalog call fails', async () => {
    const { ctx, calls } = createCtx()
    ctx.modelController.catalog = async () => {
      throw new Error('boom')
    }

    const text = await runCreate({ model: 'model-a' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.selectModel, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- model: 失败（control-hub: model catalog unavailable: boom）$/m)
  })

  test('session_create keeps the session when only reasoning_effort is given', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ reasoning_effort: 'high' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.selectModel, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- model: 失败（control-hub: reasoning_effort requires model）$/m)
  })

  test('session_create forwards agent_preset as agentPreset', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ agent_preset: 'explorer' }, ctx)

    assert.deepEqual(calls.create, [{ agentPreset: 'explorer' }])
    assert.match(text, /^- agentPreset: explorer$/m)
  })

  test('session_create delivers the required message as the initial task', async () => {
    const { ctx, calls } = createCtx()

    const text = await runCreate({ message: '  hello there  ' }, ctx)

    assert.deepEqual(calls.resolveAgent, ['new-session'])
    assert.equal(calls.followup.length, 1)
    assert.equal(calls.steer.length, 0)

    const message = calls.followup[0]!
    assert.equal(message.role, 'user')
    assert.deepEqual(message.content, [
      { type: 'text', text: `Agent ${callerId} sent a message:\n\nhello there` },
    ])
    assert.equal(message.source.kind, 'agent-message')
    assert.equal(message.source.form, 'relay')
    assert.equal(message.source.senderSessionId, callerId)
    assert.match(text, /^- started: 已投递初始任务$/m)
  })

  test('session_create starts the new session immediately after rename and model selection', async () => {
    const { ctx } = createCtx()

    const text = await runCreate(
      { title: 'Build the thing', model: 'model-a', provider: 'p1', message: 'go' },
      ctx,
    )

    assert.ok(text.indexOf('- model: p1/model-a') < text.indexOf('- started: 已投递初始任务'))
  })

  test('session_create keeps the session when the initial task cannot be delivered', async () => {
    const { ctx, calls } = createCtx()
    ctx.sessionController.resolveAgent = async (sessionId: string) => {
      calls.resolveAgent.push(sessionId)
      return { error: { code: 'session/not-found', message: 'gone' } }
    }

    const text = await runCreate({ message: 'hello' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.followup, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- started: 失败（control-hub: send failed: session\/not-found）$/m)
  })

  test('session_create requires a non-empty message', async () => {
    const { ctx, calls } = createCtx()

    assert.equal(
      await executeTool(
        createSessionCreateTool(ctx, fixedSettings(createSettings())),
        {},
        defaultExec,
      ),
      'control-hub: message is required',
    )
    assert.equal(
      await executeTool(
        createSessionCreateTool(ctx, fixedSettings(createSettings())),
        { message: '   ' },
        defaultExec,
      ),
      'control-hub: message is required',
    )
    assert.deepEqual(calls.create, [])
    assert.deepEqual(calls.resolveAgent, [])
  })

  test('session_create records ownership in the owner index', async () => {
    const { ctx } = createCtx()

    await runCreate({}, ctx)

    const owners = await readOwnerIndex()
    assert.equal(owners['new-session']?.ownerSessionId, callerId)
    assert.equal(typeof owners['new-session']?.createdAt, 'number')
  })

  test('session_create keeps existing owner entries when recording a new one', async () => {
    await recordOwner('older-session', 'older-owner')
    const { ctx } = createCtx()

    await runCreate({}, ctx)

    const owners = await readOwnerIndex()
    assert.equal(owners['older-session']?.ownerSessionId, 'older-owner')
    assert.equal(owners['new-session']?.ownerSessionId, callerId)
  })

  test('session_create reports an unknown owner when the caller id is missing', async () => {
    const { ctx } = createCtx()

    const text = await runCreate({}, ctx, { agent: {} })

    assert.match(text, /^- owner: 未知（调用方会话 id 不可用）$/m)
    assert.deepEqual(await readOwnerIndex(), {})
  })

  test('session_create returns an error text when sessionController is missing', async () => {
    const text = await runCreate(
      {},
      serviceContext({ workspaceRegistry: { list: () => workspaces } }),
    )

    assert.equal(text, 'control-hub: sessionController service is unavailable in this profile')
  })

  test('session_create wraps host create failures', async () => {
    const { ctx } = createCtx()
    ctx.sessionController.create = async () => {
      throw new Error('boom')
    }

    const text = await runCreate({}, ctx)

    assert.equal(text, 'control-hub: create failed: boom')
  })

  test('session_create reports a create response without a session id', async () => {
    const { ctx } = createCtx()
    ctx.sessionController.create = async () => ({})

    const text = await runCreate({}, ctx)

    assert.equal(text, 'control-hub: create failed: host returned no session id')
  })

  // --- policy ---------------------------------------------------------------

  test('task "optional" allows an omitted message and does not wake the session', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { task: 'optional' } })

    const text = await executeTool(
      createSessionCreateTool(ctx, fixedSettings(settings)),
      {},
      defaultExec,
    )

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.resolveAgent, [])
    assert.deepEqual(calls.followup, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- started: 未提供初始任务（未唤醒）$/m)
  })

  test('task "optional" still delivers a provided message', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { task: 'optional' } })

    const text = await runCreate({ message: 'hello' }, ctx, defaultExec, settings)

    assert.equal(calls.followup.length, 1)
    assert.match(text, /^- started: 已投递初始任务$/m)
  })

  // --- permission -----------------------------------------------------------

  test('session_create applies an explicitly requested permission preset', async () => {
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })

    const text = await runCreate({ permission_preset: 'read-only' }, ctx)

    assert.equal(calls.execute.length, 1)
    assert.equal(calls.execute[0]?.line, '/permission read-only')
    assert.deepEqual(calls.execute[0]?.args, [])
    assert.ok(calls.execute[0]?.signal instanceof AbortSignal)
    // An explicit preset wins over inheritance, so the listing is never read.
    assert.equal(calls.list, 0)
    assert.match(text, /^- permission: read-only（显式指定）$/m)
    assert.match(text, /^- started: 已投递初始任务$/m)
  })

  test('session_create keeps the session when the explicit preset is unknown', async () => {
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })

    const text = await runCreate({ permission_preset: 'nope' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.execute, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(
      text,
      /^- permission: 失败（unknown preset "nope"；可选项: read-only, workspace-write, danger-full-access）$/m,
    )
  })

  test('session_create inherits the creating session permission preset', async () => {
    const { ctx, calls } = createCtx({
      creatorPreset: 'read-only',
      commandResult: commandSuccess('preset read-only'),
    })

    const text = await runCreate({}, ctx)

    assert.equal(calls.list, 1)
    assert.equal(calls.execute.length, 1)
    assert.equal(calls.execute[0]?.line, '/permission read-only')
    assert.match(text, /^- permission: read-only（继承自创建者会话）$/m)
  })

  test('session_create does not inherit when permission.inherit is false', async () => {
    const { ctx, calls } = createCtx({
      creatorPreset: 'read-only',
      commandResult: commandSuccess('preset workspace-write'),
    })
    const settings = createSettings(
      {},
      { permission: { inherit: false, defaultPreset: 'workspace-write' } },
    )

    const text = await runCreate({}, ctx, defaultExec, settings)

    assert.equal(calls.list, 0)
    assert.equal(calls.execute.length, 1)
    assert.equal(calls.execute[0]?.line, '/permission workspace-write')
    assert.match(text, /^- permission: workspace-write（配置默认）$/m)
  })

  test('session_create leaves the preset alone when nothing decides it', async () => {
    const { ctx, calls } = createCtx({ commandResult: commandSuccess('preset read-only') })

    const text = await runCreate({}, ctx)

    assert.equal(calls.list, 1)
    assert.deepEqual(calls.execute, [])
    assert.doesNotMatch(text, /^- permission:/m)
  })

  test('the configured default preset is not used when inheritance applies', async () => {
    const { ctx, calls } = createCtx({
      creatorPreset: 'read-only',
      commandResult: commandSuccess('preset read-only'),
    })
    const settings = createSettings({}, { permission: { defaultPreset: 'danger-full-access' } })

    const text = await runCreate({}, ctx, defaultExec, settings)

    assert.equal(calls.execute[0]?.line, '/permission read-only')
    assert.match(text, /^- permission: read-only（继承自创建者会话）$/m)
  })

  test('session_create reports a rejected preset without undoing the create', async () => {
    const { ctx, calls } = createCtx({
      creatorPreset: 'read-only',
      commandResult: { commandId: 'cmd-1', result: { kind: 'error', text: 'unknown preset "read-only"' } },
    })

    const text = await runCreate({ title: 'Build the thing' }, ctx)

    assert.deepEqual(calls.create, [{}])
    assert.deepEqual(calls.rename, [{ sessionId: 'new-session', title: 'Build the thing' }])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- title: Build the thing$/m)
    assert.match(text, /^- permission: 失败（unknown preset "read-only"）$/m)
    assert.match(text, /^- started: 已投递初始任务$/m)
  })

  test('session_create reports a missing /permission command', async () => {
    const { ctx, calls } = createCtx({ creatorPreset: 'read-only' })

    const text = await runCreate({}, ctx)

    // The host resolves no command for the line, which control-hub reports.
    assert.equal(calls.execute.length, 1)
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- permission: 失败（the host offers no \/permission command）$/m)
  })

  test('session_create reports a profile without a command registry', async () => {
    const { ctx } = createCtx({ creatorPreset: 'read-only', without: ['commands'] })

    const text = await runCreate({}, ctx)

    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(text, /^- permission: 失败（the host offers no \/permission command）$/m)
  })

  test('session_create reports a permission failure when no agent is available', async () => {
    const { ctx, calls } = createCtx({ creatorPreset: 'read-only' })
    ctx.sessionController.resolveAgent = async () => ({ error: { code: 'session/not-found', message: 'gone' } })

    const text = await runCreate({}, ctx)

    assert.deepEqual(calls.execute, [])
    assert.match(text, /^已创建会话 new-session$/m)
    assert.match(
      text,
      /^- permission: 失败（session "new-session" has no live agent to run a command against）$/m,
    )
  })

  test('allowTitle: false removes the parameter and ignores a supplied title', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { allowTitle: false } })

    const tool = createSessionCreateTool(ctx, fixedSettings(settings))
    assert.equal('title' in propertiesOf(tool), false)

    const text = await runCreate({ title: 'ignored' }, ctx, defaultExec, settings)

    assert.deepEqual(calls.rename, [])
    assert.doesNotMatch(text, /^- title:/m)
  })

  test('allowModel: false removes the model parameters and ignores model arguments', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { allowModel: false } })

    const parameters = propertiesOf(createSessionCreateTool(ctx, fixedSettings(settings)))
    assert.equal('model' in parameters, false)
    assert.equal('provider' in parameters, false)
    assert.equal('reasoning_effort' in parameters, false)

    const text = await runCreate({ model: 'model-a', provider: 'p1' }, ctx, defaultExec, settings)

    assert.equal(calls.catalog, 0)
    assert.deepEqual(calls.selectModel, [])
    assert.doesNotMatch(text, /^- model:/m)
  })

  test('ownership.record: false does not write the owner index', async () => {
    const { ctx } = createCtx()
    const settings = createSettings({}, { ownership: { record: false } })

    const text = await runCreate({}, ctx, defaultExec, settings)

    assert.deepEqual(await readOwnerIndex(), {})
    assert.match(text, /^- owner: 未记录（ownership.record 已关闭）$/m)
  })

  test('attribution: false drops the body prefix but keeps the source sender', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { attribution: false } })

    await runCreate({ message: 'hello there' }, ctx, defaultExec, settings)

    const message = calls.followup[0]!
    assert.deepEqual(message.content, [{ type: 'text', text: 'hello there' }])
    assert.equal(message.source.kind, 'agent-message')
    assert.equal(message.source.senderSessionId, callerId)
  })

  test('workspace "same" only accepts the caller cwd', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings({ [ToolName.SessionCreate]: { workspace: 'same' } })

    // The policy still compares cwds; the request then carries the workspace
    // that owns the accepted cwd so the host can group the new session.
    const inherited = await runCreate({}, ctx, execWithCwd(alphaDir), settings)
    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(inherited, /^已创建会话 new-session$/m)

    const explicitSame = await runCreate({ cwd: alphaDir }, ctx, execWithCwd(alphaDir), settings)
    assert.deepEqual(calls.create.at(-1), { workspaceId: 'ws-alpha' })
    assert.match(explicitSame, /^已创建会话 new-session$/m)

    const denied = await runCreate({ cwd: betaDir }, ctx, execWithCwd(alphaDir), settings)
    assert.equal(
      denied,
      `control-hub: workspace policy "same" only allows the caller cwd "${alphaDir}"`,
    )

    const workspace = await runCreate({ workspace: 'ws-alpha' }, ctx, execWithCwd(alphaDir), settings)
    assert.match(workspace, /^已创建会话 new-session$/m)

    const otherWorkspace = await runCreate(
      { workspace: 'ws-beta' },
      ctx,
      execWithCwd(alphaDir),
      settings,
    )
    assert.match(otherWorkspace, /workspace policy "same" only allows the caller cwd/)
    assert.equal(calls.create.length, 3)
  })

  test('workspace "allowlist" requires the target to be an allowed workspace', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings(
      { [ToolName.SessionCreate]: { workspace: 'allowlist' } },
      { filters: { allowWorkspaces: ['ws-alpha'] } },
    )

    const allowed = await runCreate({ workspace: 'ws-alpha' }, ctx, defaultExec, settings)
    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(allowed, /^已创建会话 new-session$/m)

    const denied = await runCreate({ workspace: 'ws-beta' }, ctx, defaultExec, settings)
    assert.equal(
      denied,
      'control-hub: workspace policy "allowlist" does not allow workspace "ws-beta"',
    )
    assert.equal(calls.create.length, 1)
  })

  test('workspace "allowlist" accepts a cwd inside an allowed workspace', async () => {
    const { ctx, calls } = createCtx()
    const settings = createSettings(
      { [ToolName.SessionCreate]: { workspace: 'allowlist' } },
      { filters: { allowWorkspaces: ['ws-alpha'] } },
    )

    const inside = path.join(alphaDir, 'sub')
    const allowed = await runCreate({ cwd: inside }, ctx, defaultExec, settings)
    assert.deepEqual(calls.create, [{ workspaceId: 'ws-alpha' }])
    assert.match(allowed, /^已创建会话 new-session$/m)

    const outside = await runCreate({ cwd: betaDir }, ctx, defaultExec, settings)
    assert.equal(
      outside,
      `control-hub: workspace policy "allowlist" does not allow cwd "${betaDir}"`,
    )

    const inheritedOutside = await runCreate({}, ctx, execWithCwd(betaDir), settings)
    assert.equal(
      inheritedOutside,
      `control-hub: workspace policy "allowlist" does not allow the caller cwd "${betaDir}"`,
    )
  })

  test('workspace "allowlist" still decides by cwd when no workspace owns it', async () => {
    const { ctx, calls } = createCtx()
    const standalone = path.join(standaloneDir, 'work')
    const settings = createSettings(
      { [ToolName.SessionCreate]: { workspace: 'allowlist' } },
      { filters: { allowWorkspaces: [standaloneDir] } },
    )

    const text = await runCreate({ cwd: standalone }, ctx, defaultExec, settings)

    assert.deepEqual(calls.create, [{ cwd: standalone }])
    assert.match(text, /^- workspace: -$/m)
  })

  test('workspace "same" requires a caller cwd when the target is implicit', async () => {
    const settings = createSettings({ [ToolName.SessionCreate]: { workspace: 'same' } })

    const text = await runCreate({}, createCtx().ctx, execWithCwd(undefined), settings)

    assert.equal(
      text,
      'control-hub: workspace policy "same" requires a caller cwd',
    )
  })

  test('session_create schema stays within the supported keyword subset', () => {
    const tool = createSessionCreateTool(createCtx().ctx, fixedSettings(createSettings()))

    assertSupportedSchema(tool.parameters, 'session_create.parameters')
    assertSupportedSchema(tool.output.schema, 'session_create.output.schema')
    for (const [name, schema] of Object.entries(propertiesOf(tool))) {
      assert.equal('minimum' in schema, false, `session_create.${name}: "minimum" is not supported`)
      assert.equal('maximum' in schema, false, `session_create.${name}: "maximum" is not supported`)
    }
  })

  test('session_create requires a message and no longer takes initial_message', () => {
    const parameters = parametersOf(
      createSessionCreateTool(createCtx().ctx, fixedSettings(createSettings())),
    )

    assert.deepEqual(parameters.required, ['message'])
    assert.equal(parameters.properties.message?.type, 'string')
    assert.equal('initial_message' in parameters.properties, false)
  })
})

interface ToolParameters {
  readonly required: readonly string[]
  readonly properties: Record<string, Record<string, unknown>>
}

function parametersOf(tool: ToolDefinition): ToolParameters {
  return tool.parameters as unknown as ToolParameters
}

function propertiesOf(tool: ToolDefinition): Record<string, Record<string, unknown>> {
  return parametersOf(tool).properties
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
