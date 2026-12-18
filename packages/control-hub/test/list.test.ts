import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, beforeEach, describe, test } from 'node:test'

import { ownerIndexPath } from '../src/host/owner-index.js'
import { createReadTools } from '../src/tools/read.js'
import { ToolName } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import {
  createTempHome,
  executeTool,
  removeTempHome,
  serviceContext,
  toolByName,
  type FakeExec,
} from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

const callerId = 'caller'
const alphaDir = path.resolve('/fixtures/alpha')
const betaDir = path.resolve('/fixtures/beta')
const alphaSubDir = path.join(alphaDir, 'sub')

interface SessionItem {
  readonly sessionId: string
  readonly parentSessionId?: string
  readonly parentSession?: string
  readonly cwd?: string
  readonly running?: boolean
  readonly blank?: boolean
  readonly updatedAt?: unknown
  readonly projections?: { readonly values?: Record<string, unknown> }
}

const workspace = {
  id: 'ws-alpha',
  title: 'Alpha Workspace',
  path: alphaDir,
  sessionIds: ['s1'],
}

const items: readonly SessionItem[] = [
  {
    sessionId: 's1',
    cwd: alphaDir,
    running: true,
    updatedAt: Date.UTC(2026, 0, 2, 3, 4),
    projections: {
      values: {
        title: 'Fix login bug',
        modelSelection: { lastUsed: { provider: 'p1', model: 'deepseek-chat' } },
      },
    },
  },
  {
    sessionId: 's2',
    cwd: betaDir,
    blank: true,
    updatedAt: Date.UTC(2026, 0, 3, 4, 5),
    projections: {
      values: {
        title: 'Beta scratch',
        // The host's wire view folds an unused recorded choice into `next`; an
        // idle session therefore still names the model it will use.
        modelSelection: { lastUsed: null, next: { provider: 'p2', model: 'deepseek-reasoner' } },
      },
    },
  },
  {
    sessionId: 's3',
    cwd: alphaSubDir,
    updatedAt: '2026-01-04T05:06:00.000Z',
    projections: { values: { title: 'Docs update' } },
  },
]

function createCtx(overrides: Record<string, unknown> = {}): HostContext {
  return serviceContext({
    sessionController: { list: async () => ({ items }) },
    workspaceRegistry: {
      list: () => [workspace],
      archivedSessionIds: [] as string[],
    },
    sessions: { get: () => undefined },
    agents: { get: () => undefined },
    ...overrides,
  })
}

const exec: FakeExec = { agent: { id: callerId }, signal: undefined }

// A parent workspace that is listed first and whose path contains the nested
// one: exactly the shape that used to steal the nested workspace's sessions.
const parentDir = path.resolve('/fixtures/dazhi')
const childDir = path.join(parentDir, 'dazhi-teacher')

const parentWorkspace = {
  id: 'ws-dazhi',
  title: 'dazhi',
  path: parentDir,
  sessionIds: ['n2'],
}

const childWorkspace = {
  id: 'ws-dazhi-teacher',
  title: 'dazhi-teacher',
  path: childDir,
  sessionIds: ['n1'],
}

const nestedItems = [
  {
    sessionId: 'n1',
    cwd: path.join(childDir, 'src'),
    projections: { values: { title: 'Nested session' } },
  },
  {
    sessionId: 'n2',
    cwd: parentDir,
    projections: { values: { title: 'Parent session' } },
  },
]

function nestedCtx(): HostContext {
  return serviceContext({
    sessionController: { list: async () => ({ items: nestedItems }) },
    workspaceRegistry: {
      list: () => [parentWorkspace, childWorkspace],
      archivedSessionIds: [] as string[],
    },
    sessions: { get: () => undefined },
    agents: { get: () => undefined },
  })
}

function execWithCwd(cwd: string): FakeExec {
  return { agent: { id: callerId, session: { header: { cwd } } }, signal: undefined }
}

function sessionListTool(ctx: HostContext, settings = createSettings()) {
  return toolByName(createReadTools(ctx, fixedSettings(settings)), 'session_list')
}

async function runList(
  args: unknown,
  ctx: HostContext = createCtx(),
  settings = createSettings(),
  execContext: FakeExec = exec,
): Promise<string> {
  return executeTool(sessionListTool(ctx, settings), args, execContext)
}

function writeOwners(owners: Record<string, { ownerSessionId: string; createdAt?: number }>): void {
  const file = ownerIndexPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(owners), 'utf8')
}

describe('session_list', () => {
  const tempHome = createTempHome('control-hub-list-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    writeOwners({})
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('session_list returns every session by default', async () => {
    const text = await runList({})

    assert.match(
      text,
      /^ID\s+TITLE\s+WORKSPACE\s+CWD\s+STATUS\s+MODEL\s+PERMISSION\s+OWNER\s+UPDATED/,
    )
    // The MODEL column shows the model id; the provider belongs to session_get.
    // These fixtures carry no permission projection, so PERMISSION renders `-`.
    assert.match(
      text,
      /s1\s+Fix login bug\s+Alpha Workspace\s+.*\s+running\s+deepseek-chat\s+-\s+-\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    )
    assert.match(text, /s2\s+Beta scratch\s+-\s+.*\s+blank\s+deepseek-reasoner\s+-\s+-/)
    // s3 is not registered in the workspace: its name comes from the path, and
    // the cell says so.
    assert.match(text, /s3\s+Docs update\s+Alpha Workspace \(推断\)\s+.*\s+idle\s+-\s+-\s+-/)
    assert.match(text, /共 3 个会话（显示 3 个）$/)
  })

  test('session_list filters by exact normalized cwd', async () => {
    const text = await runList({ cwd: alphaDir.toUpperCase() })

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('session_list filters by case-insensitive title substring', async () => {
    const text = await runList({ title_contains: 'DOCS' })

    assert.match(text, /s3\s+Docs update/)
    assert.doesNotMatch(text, /s1/)
    assert.doesNotMatch(text, /s2/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('session_list filters by workspace title and path membership', async () => {
    const text = await runList({ workspace: 'Alpha Workspace' })

    assert.match(text, /s1\s+Fix login bug/)
    assert.match(text, /s3\s+Docs update/)
    assert.doesNotMatch(text, /s2/)
    assert.match(text, /共 2 个会话（显示 2 个）$/)
  })

  // The host exposes no explicit workspace attribution on a session, so there is
  // no id to compare against when the needle names no registered workspace.
  test('a workspace filter naming no registered workspace matches nothing', async () => {
    const text = await runList({ workspace: 'ws-unregistered' })

    assert.equal(text, '未找到匹配的会话。')
  })

  test('a throwing workspace registry degrades to no workspace attribution', async () => {
    const ctx = createCtx({
      workspaceRegistry: {
        list: () => {
          throw new Error('registry unavailable')
        },
        archivedSessionIds: [] as string[],
      },
    })

    const text = await runList({}, ctx)

    // Grouping is enrichment: the listing still renders, with `-` as workspace.
    assert.match(text, /s1\s+Fix login bug\s+-\s+/)
    assert.match(text, /共 3 个会话（显示 3 个）$/)
  })

  // --- workspace attribution column -----------------------------------------

  test('the WORKSPACE column marks a name that only the containing path produced', async () => {
    const text = await runList({})

    // s1 is registered in the workspace; s3 only lives under its path; s2 lives
    // outside every workspace.
    assert.match(text, /^s1\s+Fix login bug\s+Alpha Workspace\s+\S/m)
    assert.match(text, /^s3\s+Docs update\s+Alpha Workspace \(推断\)\s+\S/m)
    assert.match(text, /^s2\s+Beta scratch\s+-\s+\S/m)
  })

  test('a successful attach removes the inference marker', async () => {
    // Same cwd, same workspace path — only the registration differs, which is
    // exactly the change `session_update workspace: <id>` makes.
    const before = await runList({ cwd: alphaSubDir }, createCtx())
    const after = await runList(
      { cwd: alphaSubDir },
      createCtx({
        workspaceRegistry: {
          list: () => [{ ...workspace, sessionIds: ['s1', 's3'] }],
          archivedSessionIds: [] as string[],
        },
      }),
    )

    assert.match(before, /s3\s+Docs update\s+Alpha Workspace \(推断\)\s+/)
    assert.match(after, /s3\s+Docs update\s+Alpha Workspace\s+\S/)
    assert.doesNotMatch(after, /\(推断\)/)
  })

  // The host declares the cancellation signal as the second positional argument
  // of `list`, so the plugin passes the slot even when it has no signal.
  test('session_list calls the host list with a request and an explicit signal slot', async () => {
    const calls: unknown[][] = []
    const ctx = createCtx({
      sessionController: {
        list: async (...args: unknown[]) => {
          calls.push(args)
          return { items }
        },
      },
    })

    await runList({}, ctx)

    assert.equal(calls.length, 1)
    assert.equal(calls[0]?.length, 2)
    assert.deepEqual(calls[0]?.[0], {})
    assert.equal(calls[0]?.[1], undefined)
  })

  test('a nested workspace is attributed to itself instead of its parent', async () => {
    const text = await runList({}, nestedCtx())

    assert.match(text, /n1\s+Nested session\s+dazhi-teacher\s+/)
    assert.match(text, /n2\s+Parent session\s+dazhi\s+/)
  })

  test('session_list filters by the nested workspace title', async () => {
    const text = await runList({ workspace: 'dazhi-teacher' }, nestedCtx())

    assert.match(text, /n1\s+Nested session/)
    assert.doesNotMatch(text, /n2/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('session_list filters by the nested workspace id', async () => {
    const text = await runList({ workspace: 'ws-dazhi-teacher' }, nestedCtx())

    assert.match(text, /n1\s+Nested session/)
    assert.doesNotMatch(text, /n2/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('the parent workspace filter does not return a nested session it does not register', async () => {
    const text = await runList({ workspace: 'dazhi' }, nestedCtx())

    assert.match(text, /n2\s+Parent session/)
    assert.doesNotMatch(text, /n1/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('session_list filters by owner self using the owner index', async () => {
    writeOwners({ s2: { ownerSessionId: callerId, createdAt: Date.UTC(2026, 0, 3) } })

    const text = await runList({ owner: 'self' })

    assert.match(text, /s2\s+Beta scratch\s+-\s+.*\s+blank\s+deepseek-reasoner\s+-\s+self/)
    assert.doesNotMatch(text, /s1/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  // --- owner filter and subagent children -----------------------------------

  // A: recorded owner. B: a subagent child that only names its creator in the
  // listing row. C: unrelated to the caller. D: a child whose creator is
  // another session, spelled `parentSession`. E: a recorded child of that same
  // other session.
  const ownerItems: readonly SessionItem[] = [
    { sessionId: 'owner-a', cwd: alphaDir, projections: { values: { title: 'Recorded child' } } },
    {
      sessionId: 'owner-b',
      parentSessionId: callerId,
      cwd: alphaDir,
      projections: { values: { title: 'Subagent child' } },
    },
    { sessionId: 'owner-c', cwd: betaDir, projections: { values: { title: 'Unrelated' } } },
    {
      sessionId: 'owner-d',
      parentSession: 'other-caller',
      cwd: betaDir,
      projections: { values: { title: 'Other child' } },
    },
    { sessionId: 'owner-e', cwd: betaDir, projections: { values: { title: 'Other recorded' } } },
  ]

  function ownerCtx(): HostContext {
    return serviceContext({
      sessionController: { list: async () => ({ items: ownerItems }) },
      workspaceRegistry: {
        list: () => [workspace],
        archivedSessionIds: [] as string[],
      },
      sessions: { get: () => undefined },
      agents: { get: () => undefined },
    })
  }

  function seedOwnerIndex(): void {
    writeOwners({
      'owner-a': { ownerSessionId: callerId },
      'owner-e': { ownerSessionId: 'other-caller' },
    })
  }

  test('owner: self matches the recorded child and the subagent child', async () => {
    seedOwnerIndex()

    const text = await runList({ owner: 'self' }, ownerCtx())

    assert.match(text, /owner-a\s+Recorded child\s+.*\s+self/)
    assert.match(text, /owner-b\s+Subagent child\s+.*\s+-/)
    assert.doesNotMatch(text, /owner-c/)
    assert.doesNotMatch(text, /owner-d/)
    assert.doesNotMatch(text, /owner-e/)
    assert.match(text, /共 2 个会话（显示 2 个）$/)
  })

  test('the OWNER column still shows only the recorded owner for a subagent child', async () => {
    seedOwnerIndex()

    const text = await runList({ owner: 'self' }, ownerCtx())
    const childRow = text.split('\n').find((line) => line.startsWith('owner-b'))

    // Filtering uses the parent fallback, display does not: `session_get`'s
    // `owner` stays the recorded fact, so a subagent child renders `-`.
    assert.ok(childRow !== undefined, 'the subagent child must be listed')
    assert.doesNotMatch(childRow, /self/)
    assert.match(childRow, /idle\s+-\s+-\s+-\s+-$/)
  })

  test('owner: <session id> matches recorded and parent-derived children', async () => {
    seedOwnerIndex()

    const text = await runList({ owner: 'other-caller' }, ownerCtx())

    assert.match(text, /owner-d\s+Other child/)
    assert.match(text, /owner-e\s+Other recorded\s+.*\s+other-caller/)
    assert.doesNotMatch(text, /owner-a/)
    assert.doesNotMatch(text, /owner-b/)
    assert.doesNotMatch(text, /owner-c/)
    assert.match(text, /共 2 个会话（显示 2 个）$/)
  })

  test('owner: any returns every session, children included', async () => {
    seedOwnerIndex()

    const text = await runList({ owner: 'any' }, ownerCtx())

    assert.match(text, /owner-a\s+Recorded child/)
    assert.match(text, /owner-b\s+Subagent child/)
    assert.match(text, /owner-c\s+Unrelated/)
    assert.match(text, /owner-d\s+Other child/)
    assert.match(text, /owner-e\s+Other recorded/)
    assert.match(text, /共 5 个会话（显示 5 个）$/)
  })

  test('owner: self requires an identified caller even for a parent-derived child', async () => {
    seedOwnerIndex()

    const text = await runList({ owner: 'self' }, ownerCtx(), createSettings(), { agent: {} })

    assert.equal(text, '未找到匹配的会话。')
  })

  test('session_list reads the model from modelSelection.lastUsed', async () => {
    const text = await runList({})

    assert.match(text, /s1\s+Fix login bug\s+Alpha Workspace\s+.*\s+running\s+deepseek-chat\s+-/)
  })

  // Regression: the projection's wire view names the future choice `next`, not
  // `pending`. Reading `pending` made this row render `-` instead of its model.
  test('session_list renders the model when only modelSelection.next is recorded', async () => {
    const text = await runList({})

    assert.match(text, /s2\s+Beta scratch\s+-\s+.*\s+blank\s+deepseek-reasoner\s+-/)
  })

  test('session_list prefers modelSelection.next over lastUsed', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: {
                values: {
                  title: 'Switched model',
                  modelSelection: {
                    lastUsed: { provider: 'p1', model: 'model-old' },
                    next: { provider: 'p1', model: 'model-new' },
                  },
                },
              },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    assert.match(text, /s1\s+Switched model\s+.*\s+idle\s+model-new\s+-/)
    assert.doesNotMatch(text, /model-old/)
  })

  test('session_list renders "-" for a session without a recorded model', async () => {
    const text = await runList({})

    assert.match(text, /s3\s+Docs update\s+Alpha Workspace \(推断\)\s+.*\s+idle\s+-\s+-/)
  })

  test('session_list renders "-" when both model choices are empty', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: {
                values: { title: 'No model', modelSelection: { lastUsed: null, next: null } },
              },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    assert.match(text, /s1\s+No model\s+.*\s+idle\s+-\s+-/)
  })

  test('session_list ignores a non-string model recorded by a malformed projection', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: { values: { title: 'Bad model', modelSelection: { lastUsed: { model: 42 } } } },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    assert.match(text, /s1\s+Bad model\s+.*\s+idle\s+-\s+-/)
  })

  // --- permission column ----------------------------------------------------

  test('session_list renders the PERMISSION column from the permissions projection', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: {
                values: { title: 'Read only', permissions: { currentValue: 'read-only' } },
              },
            },
            {
              sessionId: 's2',
              cwd: alphaDir,
              projections: { values: { title: 'No projection' } },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    // The preset sits between MODEL and OWNER: `read-only` then the owner dash.
    assert.match(text, /s1\s+Read only\s+.*\s+idle\s+-\s+read-only\s+-/)
    assert.match(text, /s2\s+No projection\s+.*\s+idle\s+-\s+-\s+-/)
  })

  test('session_list renders "-" for a non-string permission projection value', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: { values: { title: 'Bad permission', permissions: { currentValue: 42 } } },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    assert.match(text, /s1\s+Bad permission\s+.*\s+idle\s+-\s+-\s+-/)
  })

  test('session_list shows the model id only, never the provider', async () => {
    const ctx = createCtx({
      sessionController: {
        list: async () => ({
          items: [
            {
              sessionId: 's1',
              cwd: alphaDir,
              projections: {
                values: {
                  title: 'Provider model',
                  modelSelection: { lastUsed: { provider: 'topspeed', model: 'moxing-flash' } },
                },
              },
            },
          ],
        }),
      },
    })

    const text = await runList({}, ctx)

    assert.match(text, /s1\s+Provider model\s+.*\s+idle\s+moxing-flash\s+-/)
    assert.doesNotMatch(text, /topspeed/)
  })

  test('session_list filters by archived status', async () => {
    const ctx = createCtx({
      workspaceRegistry: { list: () => [workspace], archivedSessionIds: ['s3'] },
    })

    const text = await runList({ status: 'archived' }, ctx)

    assert.match(text, /s3\s+Docs update\s+Alpha Workspace\s+.*\s+archived/)
    assert.doesNotMatch(text, /s1/)
    assert.doesNotMatch(text, /s2/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('session_list applies limit while reporting the full match count', async () => {
    const text = await runList({ limit: 2 })

    assert.match(text, /s1\s+Fix login bug/)
    assert.match(text, /s2\s+Beta scratch/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 3 个会话（显示 2 个）$/)
  })

  test('session_list returns a message when nothing matches', async () => {
    const text = await runList({ title_contains: 'no-such-title' })
    assert.equal(text, '未找到匹配的会话。')
  })

  // --- pagination -----------------------------------------------------------

  test('session_list pages through the matching set with limit and offset', async () => {
    const first = await runList({ limit: 1, offset: 0 })
    const second = await runList({ limit: 1, offset: 1 })
    const third = await runList({ limit: 1, offset: 2 })

    assert.match(first, /s1\s+Fix login bug/)
    assert.doesNotMatch(first, /s2|s3/)
    assert.match(second, /s2\s+Beta scratch/)
    assert.doesNotMatch(second, /s1|s3/)
    assert.match(third, /s3\s+Docs update/)
    assert.doesNotMatch(third, /s1|s2/)
  })

  test('session_list reports the full match count next to a page', async () => {
    const text = await runList({ limit: 2, offset: 1 })

    assert.match(text, /s2\s+Beta scratch/)
    assert.match(text, /s3\s+Docs update/)
    assert.doesNotMatch(text, /s1/)
    assert.match(text, /共 3 个会话（第 2–3 条，共 3 条匹配）$/)
    assert.doesNotMatch(text, /还有 \d+ 条未显示/)
  })

  test('session_list keeps the plain footer without an offset', async () => {
    const text = await runList({ limit: 1 })

    assert.match(text, /s1\s+Fix login bug/)
    assert.match(text, /共 3 个会话（显示 1 个）$/)
    assert.doesNotMatch(text, /还有 \d+ 条未显示/)
  })

  test('session_list hints how many rows a page leaves behind', async () => {
    const text = await runList({ limit: 1, offset: 1 })

    assert.match(text, /共 3 个会话（第 2–2 条，共 3 条匹配）$/m)
    assert.match(text, /^还有 1 条未显示，增大 offset 继续$/m)
    // The hint is the closing line, right after the footer.
    assert.ok(text.endsWith('共 3 个会话（第 2–2 条，共 3 条匹配）\n还有 1 条未显示，增大 offset 继续'))
  })

  test('session_list reports nothing when the offset is past the matching set', async () => {
    assert.equal(await runList({ limit: 1, offset: 3 }), '未找到匹配的会话。')
    assert.equal(await runList({ offset: 99 }), '未找到匹配的会话。')
  })

  test('session_list clamps a negative offset to zero', async () => {
    const text = await runList({ limit: 1, offset: -5 })

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2|s3/)
    assert.match(text, /共 3 个会话（显示 1 个）$/)
  })

  test('session_list falls back to the default offset for a non-numeric value', async () => {
    for (const offset of ['abc', null, Number.NaN, Number.POSITIVE_INFINITY]) {
      const text = await runList({ limit: 1, offset })

      assert.match(text, /s1\s+Fix login bug/, `offset ${String(offset)}`)
      assert.match(text, /共 3 个会话（显示 1 个）$/, `offset ${String(offset)}`)
    }
  })

  test('session_list pages a filtered set, not the raw listing', async () => {
    const text = await runList({ workspace: 'Alpha Workspace', limit: 1, offset: 1 })

    assert.match(text, /s3\s+Docs update/)
    assert.doesNotMatch(text, /s1/)
    assert.match(text, /共 2 个会话（第 2–2 条，共 2 条匹配）$/)
    assert.doesNotMatch(text, /还有 \d+ 条未显示/)
  })

  test('session_list returns an error text when sessionController is missing', async () => {
    const text = await runList({}, createCtx({ sessionController: undefined }))

    assert.equal(typeof text, 'string')
    assert.equal(text, 'control-hub: sessionController service is unavailable in this profile')
  })

  test('scope "workspace" only shows sessions at the caller cwd', async () => {
    const settings = createSettings({ [ToolName.SessionList]: { scope: 'workspace' } })

    const text = await runList({}, createCtx(), settings, execWithCwd(alphaDir))

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('scope "workspace" hides everything when the caller cwd is unknown', async () => {
    const settings = createSettings({ [ToolName.SessionList]: { scope: 'workspace' } })

    const text = await runList({}, createCtx(), settings, { agent: { id: callerId } })

    assert.equal(text, '未找到匹配的会话。')
  })

  test('scope "owned" only shows sessions created by the caller', async () => {
    writeOwners({ s2: { ownerSessionId: callerId } })
    const settings = createSettings({ [ToolName.SessionList]: { scope: 'owned' } })

    const text = await runList({}, createCtx(), settings)

    assert.match(text, /s2\s+Beta scratch/)
    assert.doesNotMatch(text, /s1/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('scope "owned" requires an identified caller', async () => {
    writeOwners({ s2: { ownerSessionId: callerId } })
    const settings = createSettings({ [ToolName.SessionList]: { scope: 'owned' } })

    const text = await runList({}, createCtx(), settings, { agent: {} })

    assert.equal(text, '未找到匹配的会话。')
  })

  test('filters.denySessions removes a session', async () => {
    const settings = createSettings({}, { filters: { denySessions: ['s2'] } })

    const text = await runList({}, createCtx(), settings)

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2/)
    assert.match(text, /共 2 个会话（显示 2 个）$/)
  })

  test('filters.allowSessions restricts the list to the allow list', async () => {
    const settings = createSettings({}, { filters: { allowSessions: ['s2'] } })

    const text = await runList({}, createCtx(), settings)

    assert.doesNotMatch(text, /s1/)
    assert.match(text, /s2\s+Beta scratch/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('filters.denyWorkspaces removes every session of that workspace', async () => {
    const settings = createSettings({}, { filters: { denyWorkspaces: ['Alpha Workspace'] } })

    const text = await runList({}, createCtx(), settings)

    assert.doesNotMatch(text, /s1/)
    assert.match(text, /s2\s+Beta scratch/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('filters.allowWorkspaces keeps only sessions of the listed workspaces', async () => {
    const settings = createSettings({}, { filters: { allowWorkspaces: ['ws-alpha'] } })

    const text = await runList({}, createCtx(), settings, execWithCwd(alphaDir))

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2/)
    assert.match(text, /s3\s+Docs update/)
    assert.match(text, /共 2 个会话（显示 2 个）$/)
  })

  test('deny wins over allow', async () => {
    const settings = createSettings(
      {},
      { filters: { allowSessions: ['s1', 's2'], denySessions: ['s1'] } },
    )

    const text = await runList({}, createCtx(), settings)

    assert.doesNotMatch(text, /s1/)
    assert.match(text, /s2\s+Beta scratch/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('the configured status is the default status filter', async () => {
    const settings = createSettings({ [ToolName.SessionList]: { status: 'running' } })

    const text = await runList({}, createCtx(), settings)

    assert.match(text, /s1\s+Fix login bug/)
    assert.doesNotMatch(text, /s2/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 1 个会话（显示 1 个）$/)
  })

  test('the configured limit is the default page size', async () => {
    const settings = createSettings({ [ToolName.SessionList]: { limit: 2 } })

    const text = await runList({}, createCtx(), settings)

    assert.match(text, /s1\s+Fix login bug/)
    assert.match(text, /s2\s+Beta scratch/)
    assert.doesNotMatch(text, /s3/)
    assert.match(text, /共 3 个会话（显示 2 个）$/)
  })
})
