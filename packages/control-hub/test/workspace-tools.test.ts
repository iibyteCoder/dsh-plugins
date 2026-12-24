/**
 * Behaviour of the nine workspace tools.
 *
 * The fake host mirrors the two real shapes the tools depend on: the registry
 * lists mutable workspace records (`id`, `sessionIds`, archived/pinned getters)
 * and the controller owns the eight mutations (`workspaceId`, returning
 * `WorkspaceView`s and the archive/pin sets). Every test asserts on the rendered
 * text plus the controller calls, so "did it write?" is answered by the fake
 * rather than by the wording.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'

import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings } from '../src/config/resolve.js'
import type {
  WorkspaceController,
  WorkspaceRegistry,
  WorkspaceSummary,
  WorkspaceView,
} from '../src/host/contracts.js'
import { MAX_ARCHIVE_LISTED_SESSIONS } from '../src/shared/limits.js'
import { ToolName } from '../src/shared/enums.js'
import { createTools } from '../src/tools/registry.js'
import { createWorkspaceTools } from '../src/tools/workspace.js'
import type { HostContext } from '../src/shared/types.js'
import { executeTool, serviceContext, toolByName, type FakeExec } from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

const callerId = 'caller'
const alphaDir = path.resolve('/fixtures/alpha')
const betaDir = path.resolve('/fixtures/beta')
const gammaDir = path.resolve('/fixtures/gamma')
const deltaDir = path.resolve('/fixtures/delta')

/** One recorded controller call: the method and the request it received. */
interface HostCall {
  readonly method: keyof WorkspaceController
  readonly request: unknown
}

/** The controller mutation names a test can assert on. */
type MutationName =
  | 'create'
  | 'rename'
  | 'delete'
  | 'insertBefore'
  | 'insertSessionBefore'
  | 'archiveAllSessions'
  | 'pinSession'
  | 'unpinSession'

/** The registry getters a test may need, with the recorded order intact. */
interface FakeRegistry extends WorkspaceRegistry {
  readonly pinnedSessionIds?: readonly unknown[]
}

/** The pieces one harness hands to a test. */
interface WorkspaceHarness {
  readonly ctx: HostContext
  readonly tools: readonly ToolDefinition[]
  readonly controller: WorkspaceController
  /** Every controller call, in order. */
  readonly calls: HostCall[]
  /** The live registry entities the fake controller mutates. */
  readonly workspaces: FakeWorkspaceEntity[]
  /** The live archived-session set. */
  readonly archived: string[]
  /** The live pinned-session set, most recently pinned first. */
  readonly pinned: string[]
  /** The settings the tools were built with. */
  readonly settings: ResolvedSettings
}

/** Options of {@link createHarness}. */
interface HarnessOptions {
  readonly workspaces?: readonly WorkspaceSummary[]
  readonly archived?: readonly string[]
  readonly pinned?: readonly string[]
  /** The calling session cwd; defaults to the alpha workspace path. */
  readonly callerCwd?: string
  readonly settings?: ResolvedSettings
}

/** One workspace record, with the members a test cares about. */
interface WorkspaceRecord {
  readonly id: string
  readonly title: string
  readonly path: string
  readonly sessionIds?: readonly string[]
}

/**
 * One mutable fake registry entity.
 *
 * The registry hands out entities that also carry ttachSession/
 * detachSession; the workspace tools never call them (they write through the
 * controller), but the contract type requires them, so the fake has them too.
 * The fields are mutable here because the fake controller mutates its own
 * records the way the host does.
 */
interface FakeWorkspaceEntity {
  id: string
  title: string
  path: string
  sessionIds: string[]
  attachSession(sessionId: string): Promise<void>
  detachSession(sessionId: string): Promise<void>
}

/** Build one registry entity from the fields a test names. */
function workspace(record: WorkspaceRecord): FakeWorkspaceEntity {
  return {
    id: record.id,
    title: record.title,
    path: record.path,
    sessionIds: [...(record.sessionIds ?? [])],
    attachSession: async (_sessionId: string): Promise<void> => {},
    detachSession: async (_sessionId: string): Promise<void> => {},
  }
}

/** A host-shaped error: `code`/`message`/`details` are what the controller throws. */
function remoteError(code: string, message: string, details?: unknown): Error {
  const error = new Error(message)
  return Object.assign(error, details === undefined ? { code } : { code, details })
}

/** The `WorkspaceView` a controller mutation returns for one record. */
function viewOf(record: FakeWorkspaceEntity): WorkspaceView {
  return {
    workspaceId: String(record.id),
    path: String(record.path),
    title: String(record.title),
    sessionIds: Array.isArray(record.sessionIds)
      ? record.sessionIds.filter((id): id is string => typeof id === 'string')
      : [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

/** The session ids one record accounts for. */
function membersOf(record: FakeWorkspaceEntity | undefined): readonly string[] {
  const ids = record?.sessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/**
 * Build a harness whose fake controller implements the host's real effects:
 * a created workspace is prepended, reorders mutate the arrays, archiving moves
 * every member into the archived set, pinning prepends.
 */
function createHarness(options: HarnessOptions = {}): WorkspaceHarness {
  const workspaces: FakeWorkspaceEntity[] = (options.workspaces ?? []).map((record) =>
    workspace({
      id: String(record.id ?? ""),
      title: String(record.title ?? ""),
      path: String(record.path ?? ""),
      sessionIds: Array.isArray(record.sessionIds)
        ? record.sessionIds.filter((id): id is string => typeof id === "string")
        : [],
    }),
  )
  const archived = [...(options.archived ?? [])]
  const pinned = [...(options.pinned ?? [])]
  const calls: HostCall[] = []

  /** Append one call and echo the request back for the fake to use. */
  const record = <T>(method: MutationName, request: T): T => {
    calls.push({ method, request })
    return request
  }

  const findById = (workspaceId: string): FakeWorkspaceEntity | undefined =>
    workspaces.find((candidate) => candidate.id === workspaceId)

  const controller: WorkspaceController = {
    archiveSession: async (request: unknown) => {
      void request
      return {}
    },
    unarchiveSession: async (request: unknown) => {
      void request
      return {}
    },
    create: async (request) => {
      record('create', request)
      const existing = workspaces.find((candidate) => candidate.path === request.path)
      if (existing !== undefined) return { workspace: viewOf(existing), created: false }
      const created = workspace({
        id: `ws-${workspaces.length + 1}`,
        title: path.basename(request.path),
        path: request.path,
        sessionIds: [],
      })
      workspaces.unshift(created)
      return { workspace: viewOf(created), created: true }
    },
    rename: async (request) => {
      record('rename', request)
      const target = findById(request.workspaceId)
      if (target === undefined) throw remoteError('workspace/not-found', 'no such workspace')
      const clash = workspaces.find(
        (candidate) => candidate !== target && candidate.title === request.title,
      )
      if (clash !== undefined) {
        throw remoteError('workspace/name-conflict', `title "${request.title}" is taken`)
      }
      target.title = request.title
      return { workspace: viewOf(target) }
    },
    delete: async (request) => {
      record('delete', request)
      const index = workspaces.findIndex((candidate) => candidate.id === request.workspaceId)
      if (index !== -1) workspaces.splice(index, 1)
      return { deleted: true }
    },
    insertBefore: async (request) => {
      record('insertBefore', request)
      const index = workspaces.findIndex((candidate) => candidate.id === request.workspaceId)
      const [moved] = workspaces.splice(index, 1)
      const at =
        request.beforeWorkspaceId === undefined
          ? workspaces.length
          : workspaces.findIndex((candidate) => candidate.id === request.beforeWorkspaceId)
      if (moved !== undefined) workspaces.splice(at === -1 ? workspaces.length : at, 0, moved)
      return { workspaceIds: workspaces.map((candidate) => String(candidate.id)) }
    },
    insertSessionBefore: async (request) => {
      record('insertSessionBefore', request)
      const target = findById(request.workspaceId)
      if (target === undefined) throw remoteError('workspace/not-found', 'no such workspace')
      const sessionIds = [...membersOf(target)]
      const from = sessionIds.indexOf(request.sessionId)
      const [moved] = sessionIds.splice(from, 1)
      const at =
        request.beforeSessionId === undefined
          ? sessionIds.length
          : sessionIds.indexOf(request.beforeSessionId)
      if (moved !== undefined) sessionIds.splice(at === -1 ? sessionIds.length : at, 0, moved)
      target.sessionIds = sessionIds
      return { workspace: viewOf(target) }
    },
    archiveAllSessions: async (request) => {
      record('archiveAllSessions', request)
      const target = findById(request.workspaceId)
      if (target === undefined) throw remoteError('workspace/not-found', 'no such workspace')
      const members = membersOf(target)
      const newly = members.filter((sessionId) => !archived.includes(sessionId))
      archived.push(...newly)
      return { archivedSessionIds: [...archived], newlyArchivedSessionIds: newly }
    },
    pinSession: async (request) => {
      record('pinSession', request)
      if (!pinned.includes(request.sessionId)) pinned.unshift(request.sessionId)
      return { pinnedSessionIds: [...pinned] }
    },
    unpinSession: async (request) => {
      record('unpinSession', request)
      const index = pinned.indexOf(request.sessionId)
      if (index !== -1) pinned.splice(index, 1)
      return { pinnedSessionIds: [...pinned] }
    },
  }

  const registry: FakeRegistry = {
    list: () => workspaces,
    get archivedSessionIds(): readonly string[] {
      return archived
    },
    get pinnedSessionIds(): readonly string[] {
      return pinned
    },
  }

  const settings = options.settings ?? createSettings()
  const ctx = serviceContext({
    workspaceRegistry: registry,
    workspaceController: controller,
  })
  const tools = createWorkspaceTools(ctx, fixedSettings(settings))
  return { ctx, tools, controller, calls, workspaces, archived, pinned, settings }
}

/** The execution context whose session cwd decides "the caller's workspace". */
function execFrom(cwd: string): FakeExec {
  return { agent: { id: callerId, session: { header: { cwd } } } }
}

/** Run one workspace tool by name. */
function run(
  harness: WorkspaceHarness,
  toolName: ToolName,
  args: unknown = {},
  exec: FakeExec = execFrom(alphaDir),
): Promise<string> {
  return executeTool(toolByName(harness.tools, toolName), args, exec)
}

/** Controller calls that wrote something (every method but the two session ones). */
function writeCalls(harness: WorkspaceHarness): readonly HostCall[] {
  return harness.calls
}

/** True when a controller method was called at least once. */
function called(harness: WorkspaceHarness, method: MutationName): boolean {
  return harness.calls.some((call) => call.method === method)
}

/** The single recorded request of one controller method. */
function requestOf(harness: WorkspaceHarness, method: MutationName): unknown {
  const call = harness.calls.find((entry) => entry.method === method)
  assert.ok(call !== undefined, `expected a ${method} call`)
  return call.request
}

/**
 * Replace one controller method with a failure.
 *
 * The call is still recorded, so a test can assert both the request the tool
 * attempted and that nothing else was written.
 */
function failWith(
  harness: WorkspaceHarness,
  method: MutationName,
  error: unknown,
): WorkspaceHarness {
  const replacement = async (request: unknown): Promise<never> => {
    harness.calls.push({ method, request })
    throw error
  }
  ;(harness.controller as unknown as Record<string, unknown>)[method] = replacement
  return harness
}

// --- B. workspace_list ------------------------------------------------------

describe('workspace_list', () => {
  test('reports an empty registry without failing', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /当前没有工作区/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('lists in sidebar order and marks the caller workspace', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
      callerCwd: alphaDir,
    })

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /^工作区（共 2 个，按侧栏顺序）$/m)
    assert.match(text, /^\s*1\s+\[当前\]\s+alpha\s+ws-alpha/m)
    assert.match(text, /^\s*2\s+beta\s+ws-beta/m)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('counts the members, archived members and pinned members', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir, sessionIds: ['s1', 's2', 's3'] }),
      ],
      archived: ['s1', 's3'],
      pinned: ['s2'],
    })

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /3（归档 2，置顶 1）/)
  })

  test('hides a denied workspace and reports the filtered count', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
      settings: createSettings({}, { filters: { denyWorkspaces: ['beta'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /alpha/)
    assert.doesNotMatch(text, /beta/)
    assert.match(text, /另有 1 个工作区被 filters 隐藏/)
  })

  test('narrows the listing to an allow list', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
      settings: createSettings({}, { filters: { allowWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /共 1 个/)
    assert.doesNotMatch(text, /beta/)
  })

  test('reports a listing where every workspace is filtered out', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
      settings: createSettings({}, { filters: { denyWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceList)

    assert.match(text, /没有可显示的工作区（filters 隐藏了 1 个）/)
  })

  test('reports a profile without the workspace registry', async () => {
    const harness = createHarness()
    Reflect.deleteProperty(harness.ctx, 'workspaceRegistry')

    const text = await run(harness, ToolName.WorkspaceList)

    assert.equal(text, 'control-hub: workspaceRegistry service is unavailable in this profile')
  })
})

// --- C. workspace_create / C2. filters --------------------------------------

describe('workspace_create', () => {
  test('registers a new directory with its default title', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceCreate, { path: deltaDir })

    assert.match(text, /已登记工作区（新建，位于侧栏最前）：「delta」/)
    assert.match(text, /- id: ws-1/)
    assert.deepEqual(requestOf(harness, 'create'), { path: deltaDir })
    assert.equal(called(harness, 'rename'), false)
    // The host prepends a new workspace; the fake does too, so the claim above
    // about the sidebar position is a fact of the result, not only of the text.
    assert.equal(harness.workspaces[0]?.id, 'ws-1')
  })

  test('omits the rename when the requested title equals the default title', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceCreate, {
      path: deltaDir,
      title: 'delta',
    })

    assert.deepEqual(
      harness.calls.map((call) => call.method),
      ['create'],
    )
    assert.match(text, /已登记工作区（新建，位于侧栏最前）：「delta」/)
  })

  test('returns the existing workspace for an already registered path', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })

    const text = await run(harness, ToolName.WorkspaceCreate, {
      path: alphaDir,
      title: 'renamed',
    })

    assert.match(text, /工作区已登记，未新建：「alpha」/)
    assert.match(text, /未改名；可用 workspace_rename 修改/)
    assert.equal(called(harness, 'rename'), false)
  })

  test('applies a requested title after registering, in that order', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceCreate, {
      path: deltaDir,
      title: ' delta-renamed ',
    })

    assert.deepEqual(
      harness.calls.map((call) => call.method),
      ['create', 'rename'],
    )
    assert.deepEqual(requestOf(harness, 'rename'), { workspaceId: 'ws-1', title: 'delta-renamed' })
    assert.match(text, /已登记工作区（新建，位于侧栏最前）：「delta-renamed」/)
    assert.match(text, /- 原名: delta/)
  })

  test('reports a partial success when the requested title is rejected', async () => {
    const harness = createHarness()
    failWith(harness, 'rename', remoteError('workspace/name-conflict', 'title "taken" is taken'))

    const text = await run(harness, ToolName.WorkspaceCreate, {
      path: deltaDir,
      title: 'taken',
    })

    assert.match(text, /已登记工作区（新建），但改名失败：「delta」/)
    assert.match(text, /（默认标题）/)
    assert.match(text, /workspace\/name-conflict: title "taken" is taken/)
    assert.match(text, /可稍后用 workspace_rename 重试改名/)
  })

  test('surfaces a refused path without inventing a workspace', async () => {
    const harness = createHarness()
    failWith(harness, 'create', remoteError('workspace/invalid-path', 'not a directory'))

    const text = await run(harness, ToolName.WorkspaceCreate, { path: deltaDir })

    assert.match(text, /workspace_create failed for workspace/)
    assert.match(text, /workspace\/invalid-path: not a directory/)
  })

  test('requires the path argument without calling the host', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceCreate, {})

    assert.equal(text, 'control-hub: path is required')
    assert.equal(writeCalls(harness).length, 0)
  })

  test('reports a profile without the workspace controller', async () => {
    const harness = createHarness()
    Reflect.deleteProperty(harness.ctx, 'workspaceController')

    const text = await run(harness, ToolName.WorkspaceCreate, { path: deltaDir })

    assert.equal(text, 'control-hub: workspaceController service is unavailable in this profile')
  })

  test('deny filter on the target path refuses before the host call', async () => {
    const harness = createHarness({
      settings: createSettings({}, { filters: { denyWorkspaces: [gammaDir] } }),
    })

    const text = await run(harness, ToolName.WorkspaceCreate, { path: gammaDir })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('deny filter on the requested title refuses before the host call', async () => {
    const harness = createHarness({
      settings: createSettings({}, { filters: { denyWorkspaces: ['blocked'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceCreate, {
      path: deltaDir,
      title: 'blocked',
    })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('a configured allow list that does not match refuses the registration', async () => {
    const harness = createHarness({
      settings: createSettings({}, { filters: { allowWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceCreate, { path: gammaDir })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('a configured allow list that matches lets the registration through', async () => {
    const harness = createHarness({
      settings: createSettings({}, { filters: { allowWorkspaces: [gammaDir] } }),
    })

    const text = await run(harness, ToolName.WorkspaceCreate, { path: gammaDir })

    assert.match(text, /已登记工作区（新建/)
    assert.equal(called(harness, 'create'), true)
  })
})

// --- D. workspace_rename ----------------------------------------------------

describe('workspace_rename', () => {
  test('passes the trimmed title and reports both titles', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })

    const text = await run(harness, ToolName.WorkspaceRename, {
      workspace: 'alpha',
      title: '  renamed  ',
    })

    assert.deepEqual(requestOf(harness, 'rename'), { workspaceId: 'ws-alpha', title: 'renamed' })
    assert.match(text, /已重命名工作区：「renamed」/)
    assert.match(text, /- 原标题: alpha/)
  })

  test('requires a non-blank title without calling the host', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })

    const text = await run(harness, ToolName.WorkspaceRename, {
      workspace: 'alpha',
      title: '   ',
    })

    assert.equal(text, 'control-hub: title is required')
    assert.equal(writeCalls(harness).length, 0)
  })

  test('requires a non-blank workspace selector without calling the host', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceRename, { workspace: '  ', title: 'x' })

    assert.equal(text, 'control-hub: workspace is required')
    assert.equal(writeCalls(harness).length, 0)
  })

  test('surfaces a name conflict from the host', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
    })

    const text = await run(harness, ToolName.WorkspaceRename, {
      workspace: 'alpha',
      title: 'beta',
    })

    assert.match(text, /workspace\/name-conflict: title "beta" is taken/)
  })

  test('reports an unknown workspace', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceRename, { workspace: 'nope', title: 'x' })

    assert.match(text, /工作区不存在: "nope"/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('refuses a workspace hidden by the filters without calling the host', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
      settings: createSettings({}, { filters: { denyWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceRename, {
      workspace: 'alpha',
      title: 'renamed',
    })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('reports an ambiguous title with its candidates', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-one', title: 'twin', path: alphaDir }),
        workspace({ id: 'ws-two', title: 'twin', path: betaDir }),
      ],
    })

    const text = await run(harness, ToolName.WorkspaceRename, {
      workspace: 'twin',
      title: 'renamed',
    })

    assert.match(text, /工作区标题匹配到多个: "twin"/)
    assert.match(text, /ws-one\s+twin/)
    assert.match(text, /ws-two\s+twin/)
    assert.equal(writeCalls(harness).length, 0)
  })
})

// --- E. workspace_move / E2. filters ----------------------------------------

describe('workspace_move', () => {
  test('moves before the named workspace and reports the new order', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
        workspace({ id: 'ws-gamma', title: 'gamma', path: gammaDir }),
      ],
    })

    const text = await run(harness, ToolName.WorkspaceMove, {
      workspace: 'gamma',
      before: 'alpha',
    })

    assert.deepEqual(requestOf(harness, 'insertBefore'), {
      workspaceId: 'ws-gamma',
      beforeWorkspaceId: 'ws-alpha',
    })
    assert.match(text, /已移动工作区「gamma」到「alpha」之前/)
    assert.match(text, /^\s*1\s+gamma\s+ws-gamma$/m)
  })

  test('omits the anchor field when before is not given', async () => {
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
    })

    const text = await run(harness, ToolName.WorkspaceMove, { workspace: 'alpha' })

    const request = requestOf(harness, 'insertBefore') as Record<string, unknown>
    assert.equal('beforeWorkspaceId' in request, false)
    assert.deepEqual(request, { workspaceId: 'ws-alpha' })
    assert.match(text, /已移动工作区「alpha」到侧栏末尾/)
  })

  test('refuses moving a workspace before itself without calling the host', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })

    const text = await run(harness, ToolName.WorkspaceMove, {
      workspace: 'alpha',
      before: 'ws-alpha',
    })

    assert.match(text, /不能把工作区「alpha」移到自身之前/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('reports an unknown anchor workspace', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })

    const text = await run(harness, ToolName.WorkspaceMove, {
      workspace: 'alpha',
      before: 'nope',
    })

    assert.match(text, /工作区不存在: "nope"/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('refuses a hidden target and a hidden anchor without calling the host', async () => {
    const hiddenTarget = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
      settings: createSettings({}, { filters: { denyWorkspaces: ['alpha'] } }),
    })
    const targetText = await run(hiddenTarget, ToolName.WorkspaceMove, { workspace: 'alpha' })
    assert.match(targetText, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(hiddenTarget).length, 0)

    const hiddenAnchor = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
        workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
      ],
      settings: createSettings({}, { filters: { denyWorkspaces: ['beta'] } }),
    })
    const anchorText = await run(hiddenAnchor, ToolName.WorkspaceMove, {
      workspace: 'alpha',
      before: 'beta',
    })
    assert.match(anchorText, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(hiddenAnchor).length, 0)
  })
})

// --- F. workspace_delete / F2. confirm policies -----------------------------

describe('workspace_delete', () => {
  const oneWorkspace = (): HarnessOptions => ({
    workspaces: [
      workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir, sessionIds: ['s1', 's2'] }),
    ],
    callerCwd: alphaDir,
  })

  test('demands confirm by default and writes nothing without it', async () => {
    const harness = createHarness(oneWorkspace())

    const text = await run(harness, ToolName.WorkspaceDelete, { workspace: 'alpha' })

    assert.match(text, /需要 confirm: true 才能删除工作区登记「alpha」（workspace_delete）/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('deletes with confirm and reports the sessions it ungrouped', async () => {
    const harness = createHarness(oneWorkspace())

    const text = await run(harness, ToolName.WorkspaceDelete, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.deepEqual(requestOf(harness, 'delete'), { workspaceId: 'ws-alpha' })
    assert.match(text, /已删除工作区登记：「alpha」/)
    assert.match(text, /- 原 2 个会话 → 未分组/)
    assert.match(text, /目录与会话日志未动；归档\/置顶集合不变/)
    assert.match(text, /注：若删除的是默认工作区，删除后不会再自动创建/)
  })

  test('refuses a hidden target without calling the host', async () => {
    const harness = createHarness({
      ...oneWorkspace(),
      settings: createSettings({}, { filters: { denyWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceDelete, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('reports a profile without the workspace controller or registry', async () => {
    const withoutController = createHarness(oneWorkspace())
    Reflect.deleteProperty(withoutController.ctx, 'workspaceController')
    assert.equal(
      await run(withoutController, ToolName.WorkspaceDelete, {
        workspace: 'alpha',
        confirm: true,
      }),
      'control-hub: workspaceController service is unavailable in this profile',
    )

    const withoutRegistry = createHarness(oneWorkspace())
    Reflect.deleteProperty(withoutRegistry.ctx, 'workspaceRegistry')
    assert.equal(
      await run(withoutRegistry, ToolName.WorkspaceDelete, { workspace: 'alpha', confirm: true }),
      'control-hub: workspaceRegistry service is unavailable in this profile',
    )
  })

  test('confirm: never executes without a confirmation', async () => {
    const harness = createHarness({
      ...oneWorkspace(),
      settings: createSettings({ [ToolName.WorkspaceDelete]: { confirm: 'never' } }),
    })

    const text = await run(harness, ToolName.WorkspaceDelete, { workspace: 'alpha' })

    assert.match(text, /已删除工作区登记：「alpha」/)
    assert.equal(called(harness, 'delete'), true)
  })

  test('confirm: non-owned demands confirmation only outside the caller workspace', async () => {
    const nonOwned = createSettings({ [ToolName.WorkspaceDelete]: { confirm: 'non-owned' } })
    const workspaces = [
      workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir }),
      workspace({ id: 'ws-beta', title: 'beta', path: betaDir }),
    ]

    const own = createHarness({ workspaces: workspaces.map((record) => ({ ...record })), callerCwd: alphaDir, settings: nonOwned })
    assert.match(
      await run(own, ToolName.WorkspaceDelete, { workspace: 'alpha' }),
      /已删除工作区登记/,
    )

    const foreign = createHarness({ workspaces: workspaces.map((record) => ({ ...record })), callerCwd: alphaDir, settings: nonOwned })
    assert.match(
      await run(foreign, ToolName.WorkspaceDelete, { workspace: 'beta' }),
      /需要 confirm: true/,
    )
    assert.equal(writeCalls(foreign).length, 0)
  })

  test('an unknown caller cwd counts as not owned', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
      settings: createSettings({ [ToolName.WorkspaceDelete]: { confirm: 'non-owned' } }),
    })

    const text = await run(harness, ToolName.WorkspaceDelete, { workspace: 'alpha' }, { agent: { id: callerId } })

    assert.match(text, /需要 confirm: true/)
    assert.equal(writeCalls(harness).length, 0)
  })
})

// --- G. workspace_move_session ---------------------------------------------

describe('workspace_move_session', () => {
  const withSessions = (): HarnessOptions => ({
    workspaces: [
      workspace({
        id: 'ws-alpha',
        title: 'alpha',
        path: alphaDir,
        sessionIds: ['s1', 's2', 's3'],
      }),
    ],
  })

  test('moves a session before another one of the workspace', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, {
      workspace: 'alpha',
      session_id: 's3',
      before: 's1',
    })

    assert.deepEqual(requestOf(harness, 'insertSessionBefore'), {
      workspaceId: 'ws-alpha',
      sessionId: 's3',
      beforeSessionId: 's1',
    })
    assert.match(text, /已把会话 s3 移到「alpha」中 s1 之前/)
    assert.match(text, /^\s*1\s+s3$/m)
  })

  test('omits the anchor field when before is not given', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, {
      workspace: 'alpha',
      session_id: 's1',
    })

    const request = requestOf(harness, 'insertSessionBefore') as Record<string, unknown>
    assert.equal('beforeSessionId' in request, false)
    assert.match(text, /已把会话 s1 移到「alpha」的末尾/)
  })

  test('refuses a session outside the workspace', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, {
      workspace: 'alpha',
      session_id: 's9',
    })

    assert.match(text, /会话 s9 不在工作区「alpha」中/)
    assert.match(text, /session_update\.workspace/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('refuses an anchor outside the workspace', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, {
      workspace: 'alpha',
      session_id: 's1',
      before: 's9',
    })

    assert.match(text, /锚点会话 s9 不在工作区「alpha」中/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('refuses moving a session before itself', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, {
      workspace: 'alpha',
      session_id: 's2',
      before: 's2',
    })

    assert.match(text, /不能把会话 s2 移到自身之前/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('requires the session id', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceMoveSession, { workspace: 'alpha' })

    assert.equal(text, 'control-hub: session_id is required')
    assert.equal(writeCalls(harness).length, 0)
  })
})

// --- H. pin / unpin ---------------------------------------------------------

describe('workspace_pin_session / workspace_unpin_session', () => {
  test('pins a session and reports the complete pin set', async () => {
    const harness = createHarness({ pinned: ['s0'] })

    const text = await run(harness, ToolName.WorkspacePinSession, { session_id: 's1' })

    assert.deepEqual(requestOf(harness, 'pinSession'), { sessionId: 's1' })
    assert.match(text, /已置顶会话 s1/)
    assert.match(text, /当前置顶 2 个：s1、s0/)
  })

  test('surfaces a pin failure and points at session_open for archived sessions', async () => {
    const harness = createHarness()
    failWith(
      harness,
      'pinSession',
      remoteError('gateway/bad-request', 'cannot pin session: the session is archived'),
    )

    const text = await run(harness, ToolName.WorkspacePinSession, { session_id: 's1' })

    assert.match(text, /workspace_pin_session failed for session "s1"/)
    assert.match(text, /gateway\/bad-request: cannot pin session: the session is archived/)
    assert.match(text, /可用 session_open 恢复后再试/)
  })

  test('surfaces a pin failure for an unknown session without the archived hint', async () => {
    const harness = createHarness()
    failWith(harness, 'pinSession', remoteError('session/not-found', 'no such session'))

    const text = await run(harness, ToolName.WorkspacePinSession, { session_id: 's9' })

    assert.match(text, /session\/not-found: no such session/)
    assert.doesNotMatch(text, /session_open/)
  })

  test('unpins idempotently', async () => {
    const harness = createHarness()

    const text = await run(harness, ToolName.WorkspaceUnpinSession, { session_id: 's1' })

    assert.deepEqual(requestOf(harness, 'unpinSession'), { sessionId: 's1' })
    assert.match(text, /已取消置顶会话 s1/)
    assert.match(text, /当前没有置顶会话/)
  })

  test('requires a session id for both tools without calling the host', async () => {
    for (const tool of [ToolName.WorkspacePinSession, ToolName.WorkspaceUnpinSession]) {
      const harness = createHarness()
      const text = await run(harness, tool, {})
      assert.equal(text, 'control-hub: session_id is required')
      assert.equal(writeCalls(harness).length, 0)
    }
  })

  test('reports a profile without the workspace controller', async () => {
    const harness = createHarness()
    Reflect.deleteProperty(harness.ctx, 'workspaceController')

    const text = await run(harness, ToolName.WorkspacePinSession, { session_id: 's1' })

    assert.equal(text, 'control-hub: workspaceController service is unavailable in this profile')
  })
})

// --- I. workspace_archive_sessions / I2. filters ---------------------------

describe('workspace_archive_sessions', () => {
  const withSessions = (): HarnessOptions => ({
    workspaces: [
      workspace({
        id: 'ws-alpha',
        title: 'alpha',
        path: alphaDir,
        sessionIds: ['s1', 's2', 's3'],
      }),
    ],
    callerCwd: alphaDir,
  })

  test('demands confirm by default and writes nothing without it', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, { workspace: 'alpha' })

    assert.match(text, /需要 confirm: true 才能归档工作区会话「alpha」/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('archives the workspace sessions and keeps the workspace', async () => {
    const harness = createHarness(withSessions())

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.deepEqual(requestOf(harness, 'archiveAllSessions'), { workspaceId: 'ws-alpha' })
    assert.match(text, /已归档 3 个会话（工作区「alpha」保留）/)
    assert.match(text, /本次归档: s1、s2、s3/)
    assert.match(text, /工作区保留；可用 session_open 逐个恢复/)
    assert.equal(harness.workspaces.length, 1)
  })

  test('reports an already fully archived workspace', async () => {
    const harness = createHarness({ ...withSessions(), archived: ['s1', 's2', 's3'] })

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /没有需要归档的会话（工作区「alpha」的会话都已归档）/)
  })

  test('lists at most the configured number of archived ids', async () => {
    const sessionIds = Array.from(
      { length: MAX_ARCHIVE_LISTED_SESSIONS + 2 },
      (_unused, index) => `s${index + 1}`,
    )
    const harness = createHarness({
      workspaces: [
        workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir, sessionIds }),
      ],
      callerCwd: alphaDir,
    })

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, new RegExp(`已归档 ${sessionIds.length} 个会话`))
    assert.match(text, new RegExp(`…等共 ${sessionIds.length} 个`))
    const lastListed = `s${MAX_ARCHIVE_LISTED_SESSIONS}`
    const firstUnlisted = `s${MAX_ARCHIVE_LISTED_SESSIONS + 1}`
    assert.match(text, new RegExp(lastListed))
    assert.doesNotMatch(text, new RegExp(`${firstUnlisted}[、，）]`))
  })

  test('reports active sessions from the host details and wrote nothing', async () => {
    const harness = createHarness(withSessions())
    failWith(
      harness,
      'archiveAllSessions',
      remoteError('workspace/sessions-active', '2 session(s) are active', {
        workspaceId: 'ws-alpha',
        sessions: [
          { sessionId: 's1', activity: [{ kind: 'turn' }] },
          { sessionId: 's3', activity: [{ kind: 'subagent' }, { kind: 'job' }] },
        ],
      }),
    )

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /没有归档任何会话：工作区「alpha」有活跃会话（未写入）/)
    assert.match(text, /活跃会话: s1（turn）、s3（subagent、job）/)
    assert.match(text, /workspace\/sessions-active: 2 session\(s\) are active/)
    assert.match(text, /session_list status=running/)
    assert.match(text, /session_close/)
    // Only the refused archive call happened; nothing else was written.
    assert.deepEqual(
      harness.calls.map((call) => call.method),
      ['archiveAllSessions'],
    )
  })

  test('survives a sessions-active refusal without readable details', async () => {
    const harness = createHarness(withSessions())
    failWith(
      harness,
      'archiveAllSessions',
      remoteError('workspace/sessions-active', 'sessions are active'),
    )

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /没有归档任何会话/)
    assert.match(text, /workspace\/sessions-active: sessions are active/)
    assert.match(text, /session_list status=running/)
  })

  test('refuses a hidden target without calling the host', async () => {
    const harness = createHarness({
      ...withSessions(),
      settings: createSettings({}, { filters: { denyWorkspaces: ['alpha'] } }),
    })

    const text = await run(harness, ToolName.WorkspaceArchiveSessions, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /被配置的 filters 隐藏/)
    assert.equal(writeCalls(harness).length, 0)
  })

  test('reports missing services without crashing', async () => {
    const withoutRegistry = createHarness(withSessions())
    Reflect.deleteProperty(withoutRegistry.ctx, 'workspaceRegistry')
    assert.equal(
      await run(withoutRegistry, ToolName.WorkspaceArchiveSessions, {
        workspace: 'alpha',
        confirm: true,
      }),
      'control-hub: workspaceRegistry service is unavailable in this profile',
    )

    const withoutController = createHarness(withSessions())
    Reflect.deleteProperty(withoutController.ctx, 'workspaceController')
    assert.equal(
      await run(withoutController, ToolName.WorkspaceArchiveSessions, {
        workspace: 'alpha',
        confirm: true,
      }),
      'control-hub: workspaceController service is unavailable in this profile',
    )
  })
})

// --- host error shapes ------------------------------------------------------

describe('host error normalization', () => {
  test('reports a plain string failure without dropping it', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })
    failWith(harness, 'delete', 'disk full')

    const text = await run(harness, ToolName.WorkspaceDelete, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /workspace_delete failed for workspace "alpha": disk full/)
  })

  test('reads the host error through a wrapper cause', async () => {
    const harness = createHarness({
      workspaces: [workspace({ id: 'ws-alpha', title: 'alpha', path: alphaDir })],
    })
    failWith(
      harness,
      'delete',
      new Error('gateway call failed', {
        cause: remoteError('workspace/not-found', 'Workspace "ws-alpha" not found'),
      }),
    )

    const text = await run(harness, ToolName.WorkspaceDelete, {
      workspace: 'alpha',
      confirm: true,
    })

    assert.match(text, /workspace\/not-found: Workspace "ws-alpha" not found/)
    assert.doesNotMatch(text, /gateway call failed/)
  })
})

// --- parameter contracts ----------------------------------------------------

/** The `parameters` block of one tool. */
interface ToolParameters {
  readonly required: readonly string[] | undefined
  readonly properties: Record<string, Record<string, unknown>>
}

/** The declared parameter block of one built tool. */
function parametersOf(tools: readonly ToolDefinition[], toolName: ToolName): ToolParameters {
  return toolByName(tools, toolName).parameters as unknown as ToolParameters
}

describe('workspace tool parameter contracts', () => {
  const expected: readonly (readonly [ToolName, readonly string[], readonly string[]])[] = [
    [ToolName.WorkspaceList, [], []],
    [ToolName.WorkspaceCreate, ['path'], ['path', 'title']],
    [ToolName.WorkspaceRename, ['workspace', 'title'], ['workspace', 'title']],
    [ToolName.WorkspaceMove, ['workspace'], ['workspace', 'before']],
    [ToolName.WorkspaceDelete, ['workspace'], ['workspace', 'confirm']],
    [
      ToolName.WorkspaceMoveSession,
      ['workspace', 'session_id'],
      ['workspace', 'session_id', 'before'],
    ],
    [ToolName.WorkspacePinSession, ['session_id'], ['session_id']],
    [ToolName.WorkspaceUnpinSession, ['session_id'], ['session_id']],
    [ToolName.WorkspaceArchiveSessions, ['workspace'], ['workspace', 'confirm']],
  ]

  test('every tool declares exactly its frozen parameters', () => {
    const harness = createHarness()

    for (const [toolName, required, names] of expected) {
      const parameters = parametersOf(harness.tools, toolName)
      assert.deepEqual(parameters.required ?? [], required, `${toolName}.required`)
      assert.deepEqual(
        Object.keys(parameters.properties).sort(),
        [...names].sort(),
        `${toolName}.properties`,
      )
    }
  })

  test('confirm appears only on the two gated tools', () => {
    const harness = createHarness()
    const gated = [ToolName.WorkspaceDelete, ToolName.WorkspaceArchiveSessions]

    for (const toolName of gated) {
      const confirm = parametersOf(
        createHarness().tools,
        toolName,
      ).properties.confirm as { readonly type?: unknown }
      assert.equal(confirm.type, 'boolean', toolName)
    }
    for (const toolName of expected.map(([name]) => name).filter((name) => !gated.includes(name))) {
      assert.equal(
        'confirm' in parametersOf(harness.tools, toolName).properties,
        false,
        `${toolName} must not declare confirm`,
      )
    }
  })

  test('a never confirm policy drops the confirm argument from the schema', () => {
    const harness = createHarness({
      settings: createSettings({
        [ToolName.WorkspaceDelete]: { confirm: 'never' },
        [ToolName.WorkspaceArchiveSessions]: { confirm: 'never' },
      }),
    })

    for (const toolName of [ToolName.WorkspaceDelete, ToolName.WorkspaceArchiveSessions]) {
      assert.equal(
        'confirm' in parametersOf(harness.tools, toolName).properties,
        false,
        `${toolName} must omit confirm under confirm: never`,
      )
    }
  })

  test('tool descriptions state the boundary facts the contract pins', () => {
    const harness = createHarness()
    const description = (toolName: ToolName): string => toolByName(harness.tools, toolName).description

    assert.match(description(ToolName.WorkspaceCreate), /existing directory/i)
    assert.match(description(ToolName.WorkspaceCreate), /already registered/i)
    assert.match(description(ToolName.WorkspaceDelete), /registration only/i)
    assert.match(description(ToolName.WorkspaceArchiveSessions), /without writing anything/i)
    assert.match(description(ToolName.WorkspaceMoveSession), /already belonging/i)
    assert.match(description(ToolName.WorkspaceUnpinSession), /Idempotent/i)
    assert.match(description(ToolName.WorkspaceMove), /omit it to move it to the end/i)
    assert.match(description(ToolName.WorkspaceDelete), /confirm: true/i)
  })
})

// --- J. registration --------------------------------------------------------

describe('workspace tool registration', () => {
  test('the registry appends the nine workspace tools after session_search', () => {
    const harness = createHarness()
    const registered = createTools(harness.ctx, fixedSettings(createSettings())).map(
      (tool) => tool.name,
    )

    assert.equal(registered.length, 19)
    assert.deepEqual(registered.slice(10), [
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
  })

  test('a disabled workspace tool is not registered', () => {
    const harness = createHarness()
    const registered = createTools(
      harness.ctx,
      fixedSettings(createSettings({ [ToolName.WorkspaceDelete]: { enabled: false } })),
    ).map((tool) => tool.name)

    assert.equal(registered.includes(ToolName.WorkspaceDelete), false)
    assert.equal(registered.length, 18)
  })
})
