/**
 * Unit rules of workspace attribution.
 *
 * The host exposes no explicit workspace attribution on a session, so ownership
 * is inferred from two signals in descending priority: the workspace's
 * `sessionIds` membership, then the deepest workspace path containing the cwd.
 * The registry lists a parent workspace before its nested ones and a parent's
 * path also contains every nested workspace, so a single `find` over the
 * signals would attribute nested sessions to the parent. These tests pin the
 * two-stage precedence, the attribution the lookup reports with the answer, and
 * the cwd reverse lookup that `session_create` uses to attach a new session to a
 * workspace.
 *
 * The lookup is the only place that decides *whether* a name is a registration;
 * `renderWorkspaceCell` is the only place that decides how to *display* that
 * answer. Both halves are tested here so the rule and its rendering cannot drift
 * apart.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'

import { renderWorkspaceCell } from '../src/format/renders.js'
import { workspaceForCwd, workspaceForSession } from '../src/host/workspace-lookup.js'
import { WorkspaceAttribution } from '../src/shared/enums.js'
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

    const { workspace } = workspaceForSession({ sessionId: 's-nested', cwd: childDir }, workspaces)

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('registration wins over path containment even when the parent path also matches', () => {
    const workspaces = [
      { ...parent, sessionIds: ['s-both'] },
      { ...child, sessionIds: ['s-both'] },
    ]

    const { workspace } = workspaceForSession(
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
    const { workspace } = workspaceForSession(
      { sessionId: 's-mismatch', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('a registered session whose cwd matches no workspace still belongs to it', () => {
    const workspaces = [{ ...parent, sessionIds: ['s-elsewhere'] }, child]

    const { workspace } = workspaceForSession(
      { sessionId: 's-elsewhere', cwd: path.join(orphanDir, 'work') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('an unregistered session falls back to the deepest containing path', () => {
    const workspaces = [parent, child]

    const { workspace } = workspaceForSession(
      { sessionId: 's-unregistered', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('a session outside every workspace is ungrouped', () => {
    const workspaces = [parent, child]

    const resolution = workspaceForSession(
      { sessionId: 's-outside', cwd: path.join(orphanDir, 'work') },
      workspaces,
    )

    assert.deepEqual(resolution, { workspace: null, attribution: WorkspaceAttribution.None })
  })

  test('a session with neither cwd nor registration is ungrouped', () => {
    const resolution = workspaceForSession({ sessionId: 's-blank' }, [parent, child])

    assert.deepEqual(resolution, { workspace: null, attribution: WorkspaceAttribution.None })
  })

  test('the session header shape (id instead of sessionId) is attributed too', () => {
    const workspaces = [parent, { ...child, sessionIds: ['s-header'] }]

    const { workspace } = workspaceForSession(
      { id: 's-header', meta: { cwd: childDir } },
      workspaces,
    )

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  // --- attribution ----------------------------------------------------------

  test('a registered workspace is reported as registered, not inferred', () => {
    const workspaces = [{ ...parent, sessionIds: ['s-registered'] }, child]

    const resolution = workspaceForSession(
      { sessionId: 's-registered', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(resolution.workspace?.id, 'ws-dazhi')
    assert.equal(resolution.attribution, WorkspaceAttribution.Registered)
  })

  test('a path-only answer is reported as inferred', () => {
    const workspaces = [parent, child]

    const resolution = workspaceForSession(
      { sessionId: 's-inferred', cwd: path.join(childDir, 'src') },
      workspaces,
    )

    assert.equal(resolution.workspace?.id, 'ws-dazhi-teacher')
    assert.equal(resolution.attribution, WorkspaceAttribution.Inferred)
  })

  test('the attribution changes when a registration appears, without the inference rule changing', () => {
    // The same cwd and the same cwd-containing path; only registration moves a
    // session from "inside this workspace" to "registered in it".
    const before = workspaceForSession(
      { sessionId: 's-attached', cwd: childDir },
      [parent, child],
    )
    const after = workspaceForSession(
      { sessionId: 's-attached', cwd: childDir },
      [parent, { ...child, sessionIds: ['s-attached'] }],
    )

    assert.equal(before.attribution, WorkspaceAttribution.Inferred)
    assert.equal(after.attribution, WorkspaceAttribution.Registered)
    assert.equal(after.workspace?.id, before.workspace?.id)
  })
})

describe('renderWorkspaceCell', () => {
  test('a registered workspace renders its plain name', () => {
    const cell = renderWorkspaceCell({
      workspace: child,
      attribution: WorkspaceAttribution.Registered,
    })

    assert.equal(cell, 'dazhi-teacher')
    assert.doesNotMatch(cell, /\(推断\)/)
  })

  test('an inferred workspace renders the name with the inference marker', () => {
    assert.equal(
      renderWorkspaceCell({ workspace: child, attribution: WorkspaceAttribution.Inferred }),
      'dazhi-teacher (推断)',
    )
  })

  test('no workspace renders the empty cell', () => {
    assert.equal(
      renderWorkspaceCell({ workspace: null, attribution: WorkspaceAttribution.None }),
      '-',
    )
  })

  test('a registration outranks a containing path and renders without the marker', () => {
    // The cwd is inside the nested workspace, but the parent registers the
    // session: the listing must show the registered group, unmarked.
    const resolution = workspaceForSession(
      { sessionId: 's-both', cwd: path.join(childDir, 'src') },
      [{ ...parent, sessionIds: ['s-both'] }, child],
    )

    assert.equal(renderWorkspaceCell(resolution), 'dazhi')
  })

  test('an inferred answer after leaving a group is exactly what the marker warns about', () => {
    // `session_update workspace: ""` detaches the session; the containing path
    // still names the group, so the cell keeps the name but marks its source.
    const afterDetach = workspaceForSession({ sessionId: 's-left', cwd: childDir }, [
      parent,
      { ...child, sessionIds: [] },
    ])

    assert.equal(renderWorkspaceCell(afterDetach), 'dazhi-teacher (推断)')
  })

  test('a workspace without a title falls back to its path', () => {
    const cell = renderWorkspaceCell({
      workspace: { id: 'ws-path-only', path: childDir },
      attribution: WorkspaceAttribution.Registered,
    })

    assert.equal(cell, childDir)
  })

  test('a workspace with neither title nor path renders the empty cell', () => {
    assert.equal(
      renderWorkspaceCell({
        workspace: { id: 'ws-blank' },
        attribution: WorkspaceAttribution.Registered,
      }),
      '-',
    )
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
