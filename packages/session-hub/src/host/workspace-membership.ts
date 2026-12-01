/**
 * Which workspace groups a session is registered in, and the entity methods
 * that change that registration.
 *
 * The host registry owns durable workspace entities: `list()` returns the
 * in-memory cache of them, and every entity owns `attachSession` /
 * `detachSession` for its own `sessionIds`. This module is the only place that
 * pairs an entity with the read-only summary the rules work on, so no rule has
 * to hold a host object.
 *
 * `attachSession` validates the session's stored cwd against the workspace path
 * and throws on a mismatch, while `detachSession` has no such check. The domain
 * layer therefore decides *which* groups change; this layer only executes it.
 */
import { HostService } from '../shared/enums.js'
import { sessionHubText } from '../shared/errors.js'
import type { HostContext } from '../shared/types.js'
import type {
  WorkspaceEntityContract,
  WorkspaceEntityRegistry,
  WorkspaceSummary,
} from './contracts.js'
import { matchesWorkspace, sameWorkspace } from './session-access.js'
import { serviceOf } from './services.js'

/** One workspace with both faces a membership change needs. */
export interface WorkspaceMembership {
  /** The read-only record the rules compare and report. */
  readonly workspace: WorkspaceSummary
  /** The entity that owns the mutation methods. */
  readonly entity: WorkspaceEntityContract
}

/** Why a mutation was refused before it started. */
const CANCELLED = 'the workspace change was cancelled before it started'

/**
 * Every workspace of the current profile, as a membership change sees it.
 *
 * A profile may not compose the registry, a broken one may throw, and a
 * registry entry without the mutation verbs cannot take part in a membership
 * change at all; all three degrade to "no membership" instead of failing the
 * tool call. `list()` is synchronous on the host, so this is a plain read.
 */
export function findMemberships(ctx: HostContext): readonly WorkspaceMembership[] {
  const registry = serviceOf(ctx, HostService.WorkspaceRegistry) as
    | WorkspaceEntityRegistry
    | null
    | undefined
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return []

  let listed: unknown
  try {
    listed = registry.list()
  } catch {
    return []
  }
  if (!Array.isArray(listed)) return []

  const memberships: WorkspaceMembership[] = []
  for (const entity of listed) {
    if (!isWorkspaceEntity(entity)) continue
    memberships.push({ workspace: entity, entity })
  }
  return memberships
}

/** The memberships that currently register `sessionId`. */
export function memberWorkspacesOf(
  memberships: readonly WorkspaceMembership[],
  sessionId: string,
): readonly WorkspaceMembership[] {
  return memberships.filter((membership) =>
    sessionIdsOf(membership.workspace).includes(sessionId),
  )
}

/** The membership an id, case-insensitive title or normalized path names. */
export function findMembership(
  memberships: readonly WorkspaceMembership[],
  needle: string,
): WorkspaceMembership | undefined {
  return memberships.find((membership) => matchesWorkspace(membership.workspace, needle))
}

/** Pair a summary back with its entity; `undefined` when the registry no longer lists it. */
export function membershipOf(
  memberships: readonly WorkspaceMembership[],
  workspace: WorkspaceSummary,
): WorkspaceMembership | undefined {
  return memberships.find((membership) => sameWorkspace(membership.workspace, workspace))
}

/** Remove one session from one workspace's registration. */
export async function detachFrom(
  membership: WorkspaceMembership,
  sessionId: string,
  signal?: AbortSignal,
): Promise<void> {
  refuseWhenCancelled(signal)
  await membership.entity.detachSession(sessionId)
}

/**
 * Register one session in one workspace.
 *
 * The host rejects this when the session's cwd is not exactly the workspace
 * path; the domain layer has already compared the two spellings it knows, so a
 * rejection here means the host knows a canonical path the plugin does not.
 */
export async function attachTo(
  membership: WorkspaceMembership,
  sessionId: string,
  signal?: AbortSignal,
): Promise<void> {
  refuseWhenCancelled(signal)
  await membership.entity.attachSession(sessionId)
}

/**
 * Stop a mutation the caller already cancelled.
 *
 * The host's attach/detach take no cancellation token, so the only honest use
 * of the tool signal is to refuse to start a change nobody waits for any more.
 */
function refuseWhenCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new Error(sessionHubText(CANCELLED))
}

/** The session ids a workspace summary registers, ignoring malformed entries. */
function sessionIdsOf(workspace: WorkspaceSummary): readonly string[] {
  const ids = workspace.sessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/** Whether a registry entry carries the two verbs a membership change needs. */
function isWorkspaceEntity(value: unknown): value is WorkspaceEntityContract {
  if (typeof value !== 'object' || value === null) return false
  const entity = value as { readonly attachSession?: unknown; readonly detachSession?: unknown }
  return typeof entity.attachSession === 'function' && typeof entity.detachSession === 'function'
}
