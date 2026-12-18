/**
 * Workspace-membership rules and their host adapter.
 *
 * A session can join only the workspace whose path equals its cwd, because the
 * host validates exactly that when attaching and a session's cwd never changes.
 * These tests pin what each `workspace` request means — join, leave, already
 * done, refused — plus the entity adapter the tool executes the plan through.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'

import {
  findMembership,
  findMemberships,
  memberWorkspacesOf,
  membershipOf,
  attachTo,
  detachFrom,
} from '../src/host/workspace-membership.js'
import type { WorkspaceEntityContract, WorkspaceSummary } from '../src/host/contracts.js'
import { planWorkspaceMove } from '../src/domain/workspace-move.js'
import { WorkspaceMoveKind } from '../src/shared/enums.js'
import { serviceContext } from './helpers/fixtures.js'

const alphaDir = path.resolve('/fixtures/alpha')
const betaDir = path.resolve('/fixtures/beta')

const alpha: WorkspaceSummary = {
  id: 'ws-alpha',
  title: 'alpha',
  path: alphaDir,
  sessionIds: ['s-alpha'],
}

const beta: WorkspaceSummary = {
  id: 'ws-beta',
  title: 'beta',
  path: betaDir,
  sessionIds: ['s-beta'],
}

describe('planWorkspaceMove', () => {
  test('joining another group detaches the group it leaves', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [alpha],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, {
      kind: WorkspaceMoveKind.Attach,
      target: beta,
      detachFrom: [alpha],
    })
  })

  test('joining the group it is already in changes nothing', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [beta],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, { kind: WorkspaceMoveKind.Noop, target: beta, detachFrom: [] })
  })

  test('an ungrouped session joins the target group', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, {
      kind: WorkspaceMoveKind.Attach,
      target: beta,
      detachFrom: [],
    })
  })

  test('a stale second registration is undone when the target is already joined', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [alpha, beta],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, {
      kind: WorkspaceMoveKind.Attach,
      target: beta,
      detachFrom: [alpha],
    })
  })

  test('an empty request leaves every group, in registry order', () => {
    const plan = planWorkspaceMove({
      requested: '',
      target: null,
      members: [alpha, beta],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, {
      kind: WorkspaceMoveKind.Detach,
      detachFrom: [alpha, beta],
    })
  })

  test('an empty request on an ungrouped session changes nothing', () => {
    const plan = planWorkspaceMove({
      requested: '',
      target: null,
      members: [],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, { kind: WorkspaceMoveKind.Noop, detachFrom: [] })
  })

  test('an unknown workspace is refused by the requested name', () => {
    const plan = planWorkspaceMove({
      requested: 'nope',
      target: null,
      members: [alpha],
      sessionCwd: betaDir,
    })

    assert.deepEqual(plan, { error: 'control-hub: workspace "nope" not found' })
  })

  test('a cwd that is not the workspace path is refused, naming both paths', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [alpha],
      sessionCwd: alphaDir,
    })

    assert.ok('error' in plan)
    assert.match(plan.error, /^control-hub: /)
    assert.ok(plan.error.includes(betaDir), `error must name the workspace path: ${plan.error}`)
    assert.ok(plan.error.includes(alphaDir), `error must name the session cwd: ${plan.error}`)
  })

  test('an unknown cwd is refused instead of compared as equal', () => {
    for (const sessionCwd of ['', '   ']) {
      const plan = planWorkspaceMove({ requested: 'beta', target: beta, members: [], sessionCwd })

      assert.ok('error' in plan, `blank cwd "${sessionCwd}" must be refused`)
      assert.ok(plan.error.includes(betaDir))
      assert.match(plan.error, /cwd is unknown/)
    }
  })

  test('the path comparison ignores case and trailing separators like the rest of the plugin', () => {
    const plan = planWorkspaceMove({
      requested: 'beta',
      target: beta,
      members: [beta],
      sessionCwd: `${betaDir.toUpperCase()}${path.sep}`,
    })

    assert.deepEqual(plan, { kind: WorkspaceMoveKind.Noop, target: beta, detachFrom: [] })
  })
})

/** One recorded membership mutation. */
interface EntityCall {
  readonly workspace: string
  readonly sessionId: string
}

interface EntityCalls {
  readonly attach: EntityCall[]
  readonly detach: EntityCall[]
}

/** Build a fake entity: a durable record plus the two membership verbs. */
function fakeEntity(
  record: WorkspaceSummary,
  calls: EntityCalls,
): WorkspaceEntityContract {
  const sessionIds = [...((record.sessionIds as readonly string[] | undefined) ?? [])]
  const id = String(record.id)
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

function createCalls(): EntityCalls {
  return { attach: [], detach: [] }
}

describe('workspace membership host adapter', () => {
  test('every registry entity is paired with its summary', () => {
    const calls = createCalls()
    const alphaEntity = fakeEntity(alpha, calls)
    const betaEntity = fakeEntity(beta, calls)
    const ctx = serviceContext({ workspaceRegistry: { list: () => [alphaEntity, betaEntity] } })

    const memberships = findMemberships(ctx)

    assert.equal(memberships.length, 2)
    assert.equal(memberships[0]?.workspace, alphaEntity)
    assert.equal(memberships[0]?.entity, alphaEntity)
    assert.equal(membershipOf(memberships, beta)?.entity, betaEntity)
  })

  test('a registry entry without the mutation verbs does not take part', () => {
    const ctx = serviceContext({
      workspaceRegistry: { list: () => [alpha, beta] },
    })

    assert.deepEqual(findMemberships(ctx), [])
  })

  test('a missing, throwing or non-list registry degrades to no memberships', () => {
    assert.deepEqual(findMemberships(serviceContext({})), [])
    assert.deepEqual(
      findMemberships(
        serviceContext({
          workspaceRegistry: {
            list: () => {
              throw new Error('boom')
            },
          },
        }),
      ),
      [],
    )
    assert.deepEqual(findMemberships(serviceContext({ workspaceRegistry: { list: () => null } })), [])
  })

  test('only the workspaces registering the session are its members', () => {
    const calls = createCalls()
    const alphaEntity = fakeEntity(alpha, calls)
    const betaEntity = fakeEntity(beta, calls)
    const memberships = findMemberships(
      serviceContext({ workspaceRegistry: { list: () => [alphaEntity, betaEntity] } }),
    )

    assert.deepEqual(
      memberWorkspacesOf(memberships, 's-alpha').map((membership) => membership.workspace.id),
      ['ws-alpha'],
    )
    assert.deepEqual(memberWorkspacesOf(memberships, 's-none'), [])
  })

  test('a workspace is found by id, title and normalized path', () => {
    const calls = createCalls()
    const betaEntity = fakeEntity(beta, calls)
    const memberships = findMemberships(
      serviceContext({ workspaceRegistry: { list: () => [betaEntity] } }),
    )

    for (const needle of ['ws-beta', 'beta', 'BETA', betaDir, `${betaDir.toUpperCase()}${path.sep}`]) {
      assert.equal(findMembership(memberships, needle)?.entity, betaEntity, `needle ${needle}`)
    }
    assert.equal(findMembership(memberships, 'gamma'), undefined)
  })

  test('attaching and detaching go through the entity verbs', async () => {
    const calls = createCalls()
    const alphaEntity = fakeEntity(alpha, calls)
    const betaEntity = fakeEntity(beta, calls)
    const memberships = findMemberships(
      serviceContext({ workspaceRegistry: { list: () => [alphaEntity, betaEntity] } }),
    )

    await attachTo(findMembership(memberships, 'beta')!, 's1')
    await detachFrom(findMembership(memberships, 'alpha')!, 's1')

    assert.deepEqual(calls.attach, [{ workspace: 'ws-beta', sessionId: 's1' }])
    assert.deepEqual(calls.detach, [{ workspace: 'ws-alpha', sessionId: 's1' }])
  })

  test('a cancelled signal refuses a mutation before the host is called', async () => {
    const calls = createCalls()
    const betaEntity = fakeEntity(beta, calls)
    const membership = findMemberships(
      serviceContext({ workspaceRegistry: { list: () => [betaEntity] } }),
    )[0]!

    const controller = new AbortController()
    controller.abort()

    await assert.rejects(attachTo(membership, 's1', controller.signal), /cancelled/)
    await assert.rejects(detachFrom(membership, 's1', controller.signal), /cancelled/)
    assert.deepEqual(calls.attach, [])
    assert.deepEqual(calls.detach, [])
  })
})
