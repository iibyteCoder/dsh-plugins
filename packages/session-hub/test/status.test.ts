/**
 * Cross-tool status consistency.
 *
 * `session_list` and `session_get` derive their status from one rule, so the
 * only way to state that guarantee as a test is to run both real tools over the
 * same fixtures and compare their answers. Each case below asserts the value
 * and the equality, so a future split of the rule fails here instead of in a
 * bug report.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, beforeEach, describe, test } from 'node:test'

import { ownerIndexPath } from '../src/host/owner-index.js'
import { SessionStatus } from '../src/shared/enums.js'
import type { HostContext } from '../src/shared/types.js'
import { createReadTools } from '../src/tools/read.js'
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
const rootDir = path.resolve('/fixtures/status')
const createdAt = Date.UTC(2026, 0, 2, 3, 4)

interface Row {
  readonly sessionId: string
  readonly running?: boolean
  readonly blank?: boolean
}

/** A durable header without an `id`, so the requested id is the rendered one. */
const header: Record<string, unknown> = { version: 4, createdAt, cwd: rootDir }

function ctxWith(rows: readonly Row[], archived: readonly string[], agentStatus: string): HostContext {
  return serviceContext({
    sessionController: { list: async () => ({ items: rows }) },
    workspaceRegistry: {
      list: () => [{ id: 'ws-status', title: 'Status', path: rootDir }],
      archivedSessionIds: archived,
    },
    sessions: { get: () => ({ header, snapshotEvents: () => [] }) },
    agents: { get: () => ({ status: agentStatus }) },
  })
}

const exec: FakeExec = { agent: { id: callerId }, signal: undefined }

async function listStatus(ctx: HostContext, id: string): Promise<string> {
  const tool = toolByName(createReadTools(ctx, fixedSettings(createSettings())), 'session_list')
  const text = await executeTool(tool, {}, exec)
  const line = text.split('\n').find((candidate) => candidate.startsWith(`${id} `))
  assert.ok(line !== undefined, `session_list did not render "${id}"`)
  // Columns are separated by runs of spaces; STATUS is the fourth one after the
  // id, title and workspace, and the paths under /fixtures contain none.
  const cells = line.split(/\s{2,}/).map((cell) => cell.trim())
  assert.ok(cells.length >= 5, `unexpected row shape: ${line}`)
  return cells[4] ?? ''
}

async function getStatus(ctx: HostContext, id: string): Promise<string> {
  const tool = toolByName(createReadTools(ctx, fixedSettings(createSettings())), 'session_get')
  const text = await executeTool(tool, { session_id: id }, exec)
  const line = text.split('\n').find((candidate) => candidate.startsWith('- status: '))
  assert.ok(line !== undefined, `session_get did not render a status for "${id}"`)
  return line.slice('- status: '.length)
}

/** Both tools' status for one session, asserted to be the same value. */
async function bothStatuses(ctx: HostContext, id: string): Promise<string> {
  const listed = await listStatus(ctx, id)
  const detail = await getStatus(ctx, id)
  assert.equal(detail, listed, `session_list and session_get disagree about "${id}"`)
  return listed
}

describe('session status consistency', () => {
  const tempHome = createTempHome('session-hub-status-')

  beforeEach(() => {
    process.env.DSH_HOME = tempHome
    fs.mkdirSync(path.dirname(ownerIndexPath()), { recursive: true })
    fs.writeFileSync(ownerIndexPath(), JSON.stringify({}), 'utf8')
  })

  after(() => {
    removeTempHome(tempHome)
  })

  test('a blank session stays blank even while a live agent reports idle', async () => {
    const ctx = ctxWith([{ sessionId: 'blank-1', blank: true }], [], 'idle')

    assert.equal(await bothStatuses(ctx, 'blank-1'), SessionStatus.Blank)
  })

  test('a running session is running in both tools', async () => {
    const ctx = ctxWith([{ sessionId: 'running-1', running: true }], [], 'idle')

    assert.equal(await bothStatuses(ctx, 'running-1'), SessionStatus.Running)
  })

  test('a session that is neither running nor blank is idle in both tools', async () => {
    // The live agent is idle too: an idle row must not be promoted to running by
    // an agent that merely exists.
    const ctx = ctxWith([{ sessionId: 'idle-1' }], [], 'idle')

    assert.equal(await bothStatuses(ctx, 'idle-1'), SessionStatus.Idle)
  })

  test('archiving wins over running in both tools', async () => {
    const ctx = ctxWith([{ sessionId: 'archived-1', running: true }], ['archived-1'], 'running')

    assert.equal(await bothStatuses(ctx, 'archived-1'), SessionStatus.Archived)
  })

  test('archiving wins over blank in both tools', async () => {
    const ctx = ctxWith([{ sessionId: 'archived-2', blank: true }], ['archived-2'], 'idle')

    assert.equal(await bothStatuses(ctx, 'archived-2'), SessionStatus.Archived)
  })

  test('a session missing from the listing and without a live agent is unknown', async () => {
    const ctx = serviceContext({
      sessionController: { list: async () => ({ items: [] }) },
      workspaceRegistry: {
        list: () => [{ id: 'ws-status', title: 'Status', path: rootDir }],
        archivedSessionIds: [] as string[],
      },
      sessions: { get: () => ({ header, snapshotEvents: () => [] }) },
      agents: { get: () => undefined },
    })

    assert.equal(await getStatus(ctx, 'missing-1'), SessionStatus.Unknown)
  })

  test('a session missing from the listing falls back to its live agent status', async () => {
    const ctx = serviceContext({
      sessionController: { list: async () => ({ items: [] }) },
      workspaceRegistry: {
        list: () => [{ id: 'ws-status', title: 'Status', path: rootDir }],
        archivedSessionIds: [] as string[],
      },
      sessions: { get: () => ({ header, snapshotEvents: () => [] }) },
      agents: { get: () => ({ status: 'running' }) },
    })

    assert.equal(await getStatus(ctx, 'cold-running'), SessionStatus.Running)
  })
})
