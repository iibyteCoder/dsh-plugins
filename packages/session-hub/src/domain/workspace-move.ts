/**
 * Workspace-membership rules of `session_update`.
 *
 * A session can only be attached to a workspace whose path equals its cwd — the
 * host validates exactly that — and a session's cwd is an identity field, so
 * "moving" a session never changes where it lives: it corrects which group
 * registers it. The rule is stated once here so the tool and its tests cannot
 * disagree about what a `workspace` argument means, and so a rejection names
 * the two paths that had to match.
 *
 * The plan is computed before any host call: a request the rules reject leaves
 * the session in exactly the groups it was in.
 */
import type { WorkspaceSummary } from '../host/contracts.js'
import { cwdKey, sameWorkspace } from '../host/session-access.js'
import { sessionHubText } from '../shared/errors.js'

/**
 * The three possible effects of a `session_update.workspace` argument.
 *
 * `Attach` and `Detach` are host mutations; `Noop` is the idempotent answer to
 * a request that the current membership already satisfies.
 */
export enum WorkspaceMoveKind {
  Attach = 'attach',
  Detach = 'detach',
  Noop = 'noop',
}

/** What the caller asked for and what the host currently reports. */
export interface WorkspaceMoveRequest {
  /** The `workspace` argument, trimmed; `''` means "leave every group". */
  readonly requested: string
  /** The workspace that answered the request, or `null` when none matched. */
  readonly target: WorkspaceSummary | null
  /** The workspaces that currently register the session, in registry order. */
  readonly members: readonly WorkspaceSummary[]
  /** The session cwd as the host reports it; `''` when it cannot be read. */
  readonly sessionCwd: string
}

/** The ordered host calls one accepted request implies. */
export interface WorkspaceMovePlan {
  readonly kind: WorkspaceMoveKind
  /** The workspace the session must end up in; absent when it leaves every one. */
  readonly target?: WorkspaceSummary
  /** The workspaces to detach from, in registry order. */
  readonly detachFrom: readonly WorkspaceSummary[]
}

/** A request the plugin refuses instead of sending it to the host. */
export interface WorkspaceMoveError {
  readonly error: string
}

export type WorkspaceMoveOutcome = WorkspaceMovePlan | WorkspaceMoveError

/**
 * Decide what a `workspace` argument means for one session.
 *
 * Three requests are possible, and each has exactly one answer:
 *
 * - `''` — leave every group; a session that is already ungrouped needs nothing;
 * - a workspace the session already belongs to — nothing to move, unless it is
 *   also registered somewhere else, which is then the only thing to undo;
 * - a workspace the session is not in — detach from every other group and
 *   attach there.
 */
export function planWorkspaceMove(request: WorkspaceMoveRequest): WorkspaceMoveOutcome {
  if (request.requested === '') return planLeaveAll(request.members)

  const target = request.target
  if (target === null) {
    return { error: sessionHubText(`workspace "${request.requested}" not found`) }
  }

  const rejection = pathRejection(request.sessionCwd, target)
  if (rejection !== '') return { error: rejection }

  const detachFrom = request.members.filter((member) => !sameWorkspace(member, target))
  const alreadyMember = detachFrom.length < request.members.length
  const kind =
    alreadyMember && detachFrom.length === 0 ? WorkspaceMoveKind.Noop : WorkspaceMoveKind.Attach
  return { kind, target, detachFrom }
}

/** The "leave every group" plan: nothing to do only when nothing is joined. */
function planLeaveAll(members: readonly WorkspaceSummary[]): WorkspaceMovePlan {
  if (members.length === 0) return { kind: WorkspaceMoveKind.Noop, detachFrom: [] }
  return { kind: WorkspaceMoveKind.Detach, detachFrom: members }
}

/**
 * Why attaching to `target` has to be refused, or `''` when the paths match.
 *
 * The host compares its own realpath-normalized cwd with the workspace's
 * canonical path; session-hub only has the spellings the host reported, so it
 * refuses a request the host would reject rather than letting the host throw
 * after the detach half has already happened.
 */
function pathRejection(sessionCwd: string, target: WorkspaceSummary): string {
  const targetPath = typeof target.path === 'string' ? target.path : ''
  const cwd = cwdKey(sessionCwd)
  if (cwd === '') {
    return sessionHubText(
      `session cwd is unknown, so it cannot equal workspace path "${targetPath}"`,
    )
  }
  if (cwd === cwdKey(targetPath)) return ''
  return sessionHubText(`workspace path "${targetPath}" does not equal session cwd "${sessionCwd}"`)
}
