/**
 * Unit rules of workspace attribution.
 *
 * The host exposes no explicit workspace attribution on a session, so ownership
 * is inferred from two signals in descending priority: the workspace's
 * `sessionIds` membership, then the deepest workspace path containing the cwd.
 * The registry lists a parent workspace before its nested ones and a parent's
 * path also contains every nested workspace, so a single `find` over the
 * signals would attribute nested sessions to the parent. These tests pin the
 * two-stage precedence and the cwd reverse lookup that `session_create` uses to
 * attach a new session to a workspace.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'

import { workspaceForCwd, workspaceForSession } from '../src/host/workspace-lookup.js'
import type { WorkspaceSummary } from '../src/host/contracts.js'

const parentDir = path.resolve('/fixtures/dazhi')
const childDir = path.join(parentDir, 'dazhi-teacher')
const orphanDir = path.resolve('/fixtures/orphan')

const parent: WorkspaceSummary = {
  id: 'ws-dazhi',
  title: 'dazhi',
  path: parentDir,
  sessionIds: [],
}

const child: WorkspaceSummary = {
  id: 'ws-dazhi-teacher',
  title: 'dazhi-teacher',
  path: childDir,
  sessionIds: [],
}

describe('workspaceForSession', () => {
  test('a session registered in the nested workspace belongs to it, not the parent', () => {
    const workspaces = [parent, { ...child, sessionIds: ['s-nested'] }]

    const workspace = workspaceForSession(
      { sessionId: 's-nested', cwd: childDir },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('registration wins over path containment even when the parent path also matches', () => {
    const workspaces = [
      { ...parent, sessionIds: ['s-both'] },
      { ...child, sessionIds: ['s-both'] },
    ]

    const workspace = workspaceForSession(
      { sessionId: 's-both', cwd: path.join(childDir, 'deeper') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('registration wins over the containing path when the two disagree', () => {
    const workspaces = [
      { ...parent, sessionIds: ['s-mismatch'] },
      { ...child, sessionIds: [] },
    ]

    // The cwd alone would resolve to the nested workspace; the explicit
    // membership is the stronger fact and must win.
    const workspace = workspaceForSession(
      { sessionId: 's-mismatch', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('a registered session whose cwd matches no workspace still belongs to it', () => {
    const workspaces = [{ ...parent, sessionIds: ['s-elsewhere'] }, child]

    const workspace = workspaceForSession(
      { sessionId: 's-elsewhere', cwd: path.join(orphanDir, 'work') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('an unregistered session falls back to the deepest containing path', () => {
    const workspaces = [parent, child]

    const workspace = workspaceForSession(
      { sessionId: 's-unregistered', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('a session outside every workspace is ungrouped', () => {
    const workspaces = [parent, child]

    const workspace = workspaceForSession(
      { sessionId: 's-outside', cwd: path.join(orphanDir, 'work') },
      workspaces,
    )

    assert.equal(workspace, undefined)
  })

  test('a session with neither cwd nor registration is ungrouped', () => {
    const workspace = workspaceForSession({ sessionId: 's-blank' }, [parent, child])

    assert.equal(workspace, undefined)
  })

  test('the session header shape (id instead of sessionId) is attributed too', () => {
    const workspaces = [parent, { ...child, sessionIds: ['s-header'] }]

    const workspace = workspaceForSession({ id: 's-header', meta: { cwd: childDir } }, workspaces)

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })
})

describe('workspaceForCwd', () => {
  const workspaces = [parent, child]

  test('an exact path match wins', () => {
    const workspace = workspaceForCwd(childDir, workspaces)

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('a path inside a workspace resolves to the deepest containing one', () => {
    const workspace = workspaceForCwd(path.join(childDir, 'src', 'tools'), workspaces)

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('a path equal to the parent path picks the parent', () => {
    const workspace = workspaceForCwd(parentDir, workspaces)

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('a path matching no workspace has no owner', () => {
    assert.equal(workspaceForCwd(path.join(orphanDir, 'src'), workspaces), undefined)
  })

  test('a blank cwd has no owner', () => {
    assert.equal(workspaceForCwd('   ', workspaces), undefined)
  })

  test('an exact match ignores case and trailing separators', () => {
    const workspace = workspaceForCwd(`${childDir.toUpperCase()}${path.sep}`, workspaces)

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('among equal exact paths the first identified workspace wins', () => {
    const twin = { ...child, id: 'ws-twin', title: 'twin' }
    const workspace = workspaceForCwd(childDir, [parent, twin, child])

    assert.equal(workspace?.id, 'ws-twin')
  })

  test('a workspace without a non-empty string id is never returned', () => {
    const anonymous = { title: 'anonymous', path: childDir, sessionIds: [] as string[] }
    const blank = { id: '   ', title: 'blank', path: childDir, sessionIds: [] as string[] }

    assert.equal(workspaceForCwd(childDir, [anonymous, blank]), undefined)
    assert.equal(
      workspaceForCwd(path.join(childDir, 'src'), [anonymous, blank]),
      undefined,
    )
  })

  test('the id-less workspace cannot shadow an identified one', () => {
    const anonymous = { title: 'anonymous', path: path.join(childDir, 'nested') }
    const identified = { ...child, id: 'ws-identified', path: path.join(childDir, 'nested') }

    const workspace = workspaceForCwd(path.join(childDir, 'nested', 'src'), [
      anonymous,
      identified,
    ])

    assert.equal(workspace?.id, 'ws-identified')
  })
})
