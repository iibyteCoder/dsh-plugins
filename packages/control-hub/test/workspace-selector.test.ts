/**
 * Unit rules of the strict workspace selector.
 *
 * A mutation resolves its `workspace` argument through these rules, so the order
 * is the contract: `id` is identity, a normalized `path` is the directory the
 * host canonicalized, and a `title` is only a display label — two workspaces may
 * share one, and that case must be reported rather than resolved by picking the
 * first hit. The cases below pin every branch of the result union, plus the two
 * questions the workspace tools build on top of it: whether the configured
 * filters hide a workspace, and which workspace the caller currently sits in.
 *
 * Every fixture is a `WorkspaceSummary`, the same read-only projection the
 * registry entities satisfy, so the rules are tested against what the tools will
 * actually pass in.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'

import type { ResolvedFilters } from '../src/config/resolve.js'
import {
  callerWorkspaceOf,
  isWorkspaceVisible,
  resolveWorkspaceSelector,
} from '../src/domain/workspace-selector.js'
import type { WorkspaceSummary } from '../src/host/contracts.js'
import { WorkspaceSelectorFailure } from '../src/shared/enums.js'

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

/** The subset of the filter config these rules read. */
interface FilterOverrides {
  readonly allowWorkspaces?: readonly string[]
  readonly denyWorkspaces?: readonly string[]
}

/** A complete filter config, defaulting every list to empty. */
function filters(overrides: FilterOverrides = {}): ResolvedFilters {
  return {
    allowWorkspaces: overrides.allowWorkspaces ?? [],
    denyWorkspaces: overrides.denyWorkspaces ?? [],
    allowSessions: [],
    denySessions: [],
  }
}

describe('resolveWorkspaceSelector', () => {
  const workspaces = [parent, child]

  test('an exact id resolves the workspace', () => {
    const result = resolveWorkspaceSelector(workspaces, 'ws-dazhi-teacher')

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi-teacher')
  })

  test('a path resolves case-insensitively and ignores a trailing separator', () => {
    const result = resolveWorkspaceSelector(
      workspaces,
      `${childDir.toUpperCase()}${path.sep}`,
    )

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi-teacher')
  })

  test('a path resolves when spelled with forward slashes', () => {
    const result = resolveWorkspaceSelector(workspaces, childDir.replaceAll('\\', '/'))

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi-teacher')
  })

  test('a title resolves case-insensitively', () => {
    const result = resolveWorkspaceSelector(workspaces, 'DAZHI-TEACHER')

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi-teacher')
  })

  test('the needle is trimmed before it is matched', () => {
    for (const needle of ['  ws-dazhi  ', '\tdazhi\n']) {
      const result = resolveWorkspaceSelector(workspaces, needle)
      assert.equal(result.ok, true, `needle ${JSON.stringify(needle)} did not resolve`)
      assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi')
    }
  })

  test('an id beats a workspace whose title spells the same text', () => {
    const shadow: WorkspaceSummary = {
      id: 'ws-shadow',
      title: 'ws-dazhi',
      path: path.join(orphanDir, 'shadow'),
      sessionIds: [],
    }

    const result = resolveWorkspaceSelector([shadow, parent], 'ws-dazhi')

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi')
  })

  test('a path beats a workspace whose title spells the path', () => {
    const titled: WorkspaceSummary = {
      id: 'ws-titled',
      title: childDir,
      path: path.join(orphanDir, 'titled'),
      sessionIds: [],
    }

    const result = resolveWorkspaceSelector([titled, child], childDir)

    assert.equal(result.ok, true)
    assert.equal(result.ok ? result.workspace.id : undefined, 'ws-dazhi-teacher')
  })

  test('two workspaces sharing a title are ambiguous and both are reported', () => {
    const twin: WorkspaceSummary = {
      id: 'ws-twin',
      title: 'DAZHI',
      path: path.join(orphanDir, 'twin'),
      sessionIds: [],
    }

    const result = resolveWorkspaceSelector([parent, twin], 'dazhi')

    assert.equal(result.ok, false)
    assert.equal(result.ok ? undefined : result.reason, WorkspaceSelectorFailure.Ambiguous)
    assert.deepEqual(
      result.ok ? [] : result.candidates.map((candidate) => candidate.id),
      ['ws-dazhi', 'ws-twin'],
    )
  })

  test('an unknown needle is not-found with no candidates', () => {
    const result = resolveWorkspaceSelector(workspaces, 'no-such-workspace')

    assert.equal(result.ok, false)
    assert.equal(result.ok ? undefined : result.reason, WorkspaceSelectorFailure.NotFound)
    assert.deepEqual(result.ok ? [] : result.candidates, [])
  })

  test('an empty or blank needle is a parameter error', () => {
    for (const needle of ['', '   ', '\t\n']) {
      const result = resolveWorkspaceSelector(workspaces, needle)
      assert.equal(result.ok, false, `needle ${JSON.stringify(needle)} resolved`)
      assert.equal(result.ok ? undefined : result.reason, WorkspaceSelectorFailure.EmptyNeedle)
      assert.deepEqual(result.ok ? [] : result.candidates, [])
    }
  })

  test('a workspace without a string id is still reachable by path', () => {
    const anonymous: WorkspaceSummary = { title: 'anonymous', path: childDir, sessionIds: [] }

    const byPath = resolveWorkspaceSelector([anonymous], childDir)
    const byTitle = resolveWorkspaceSelector([anonymous], 'anonymous')

    assert.equal(byPath.ok, true)
    assert.equal(byTitle.ok, true)
  })
})

describe('isWorkspaceVisible', () => {
  test('an empty filter set hides nothing', () => {
    assert.equal(isWorkspaceVisible(parent, filters()), true)
  })

  test('a deny needle hides the workspace', () => {
    assert.equal(isWorkspaceVisible(parent, filters({ denyWorkspaces: ['dazhi'] })), false)
  })

  test('a deny needle matches by id and by path too', () => {
    assert.equal(isWorkspaceVisible(parent, filters({ denyWorkspaces: ['ws-dazhi'] })), false)
    assert.equal(isWorkspaceVisible(parent, filters({ denyWorkspaces: [parentDir] })), false)
  })

  test('an allow list admits its hits and hides the rest', () => {
    const only = filters({ allowWorkspaces: ['dazhi-teacher'] })

    assert.equal(isWorkspaceVisible(child, only), true)
    assert.equal(isWorkspaceVisible(parent, only), false)
  })

  test('deny wins over an allow hit', () => {
    const both = filters({ allowWorkspaces: ['dazhi'], denyWorkspaces: ['dazhi'] })

    assert.equal(isWorkspaceVisible(parent, both), false)
  })
})

describe('callerWorkspaceOf', () => {
  const workspaces = [parent, child]

  test('a caller inside a nested workspace sits in the deepest one', () => {
    const workspace = callerWorkspaceOf(workspaces, path.join(childDir, 'src', 'tools'))

    assert.equal(workspace?.id, 'ws-dazhi-teacher')
  })

  test('a caller exactly at a workspace path sits in that workspace', () => {
    const workspace = callerWorkspaceOf(workspaces, parentDir)

    assert.equal(workspace?.id, 'ws-dazhi')
  })

  test('a caller outside every workspace has none', () => {
    assert.equal(callerWorkspaceOf(workspaces, path.join(orphanDir, 'work')), undefined)
  })

  test('an unknown caller cwd has none', () => {
    assert.equal(callerWorkspaceOf(workspaces, ''), undefined)
    assert.equal(callerWorkspaceOf(workspaces, '   '), undefined)
  })
})
