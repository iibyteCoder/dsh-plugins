/**
 * Workspace questions: which workspaces exist, and which one owns a session.
 * The registry is the only source of workspace facts, but its fields are
 * optional and rules layer on them: a match by id, title or normalized path;
 * the deepest containing path; explicit membership beating a path coincidence.
 * Stating them once keeps `session_list`, `session_create` and `session_update`
 * agreeing about ownership. Read side only: the mutations live in
 * `workspace-membership.ts`. A lookup reports *how* it answered as well as the
 * answer, because a registered membership and a containing path are not the
 * same fact.
 */

import { HostService, WorkspaceAttribution } from '../shared/enums.js'
import { cwdKey, isWithinPath } from '../shared/paths.js'
import type { HostContext, WorkspaceResolution } from '../shared/types.js'
import type { IdentifiedWorkspace, SessionSummary, WorkspaceRegistry, WorkspaceSummary } from './contracts.js'
import { readServices, serviceOf } from './services.js'
import { sessionCwd, sessionIdOf } from './session-fields.js'

/** The ids the workspace registry currently reports as archived. */
export function archivedSessionIds(registry: WorkspaceRegistry | undefined): string[] {
  const ids = registry?.archivedSessionIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/** The archived ids of the current profile. */
export function readArchivedIds(ctx: HostContext): string[] {
  return archivedSessionIds(readServices(ctx).workspaces)
}

export function isArchived(registry: WorkspaceRegistry | undefined, id: string): boolean {
  const ids = registry?.archivedSessionIds
  return Array.isArray(ids) && ids.includes(id)
}

/**
 * Load the workspace listing; failures degrade to "no workspaces".
 * The host `list()` is synchronous, so a promise-shaped value is a broken
 * registry, not a pending one, and the array check rejects it with every other
 * unexpected shape.
 */
export function loadWorkspaces(
  registry: WorkspaceRegistry | undefined,
): readonly WorkspaceSummary[] {
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return []
  try {
    const listed = registry.list()
    return Array.isArray(listed) ? listed : []
  } catch {
    return []
  }
}

/** True when a workspace matches an id, case-insensitive title, or normalized path. */
export function matchesWorkspace(workspace: WorkspaceSummary, needle: string): boolean {
  if (typeof workspace.id === 'string' && workspace.id === needle) return true
  if (typeof workspace.title === 'string' && workspace.title.toLowerCase() === needle.toLowerCase()) {
    return true
  }
  const key = cwdKey(needle)
  return key !== '' && cwdKey(workspace.path) === key
}

/**
 * Whether two summaries describe the same workspace.
 * The registry id is the identity the host itself uses; a summary without one
 * can only be matched by its path, so the comparison degrades instead of
 * reporting a false "different workspace".
 */
export function sameWorkspace(left: WorkspaceSummary, right: WorkspaceSummary): boolean {
  if (typeof left.id === 'string' && left.id !== '') {
    return typeof right.id === 'string' && left.id === right.id
  }
  const key = cwdKey(left.path)
  return key !== '' && key === cwdKey(right.path)
}

/** Resolve a workspace argument against the current registry. */
export function findWorkspace(ctx: HostContext, needle: string): WorkspaceSummary | null {
  const registry = serviceOf(ctx, HostService.WorkspaceRegistry) as WorkspaceRegistry | undefined
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return null

  let listed: readonly WorkspaceSummary[]
  try {
    listed = registry.list()
  } catch {
    return null
  }

  const workspaces = Array.isArray(listed) ? listed : []
  const match = workspaces.find((workspace) => matchesWorkspace(workspace, needle))
  if (match === undefined || typeof match.id !== 'string' || match.id === '') return null
  return match
}

/**
 * The workspace a session belongs to, and how that answer was obtained.
 *
 * The host exposes no explicit "this session belongs to that workspace" field —
 * neither the listing row nor the session header carries one — so ownership can
 * only be inferred, in descending priority:
 *
 * 1. the workspace whose `sessionIds` registers the session (deepest on ties);
 * 2. the deepest workspace whose `path` contains the session cwd.
 *
 * Registration wins because it is an explicit membership fact, while a path is
 * only a durable naming coincidence. The registry lists a parent workspace
 * before its nested ones and a parent's path also contains the child's
 * sessions, which is why the deepest candidate is taken. Only when neither rule
 * matches is the session ungrouped. The answer carries which rule fired: the
 * path rule keeps naming a group after the session left it, so the name alone
 * cannot distinguish membership from coincidence.
 */
export function workspaceForSession(
  item: SessionSummary,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceResolution {
  const id = sessionIdOf(item)
  if (id !== '') {
    const registered = deepest(
      workspaces.filter(
        (workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(id),
      ),
    )
    if (registered !== undefined) {
      return { workspace: registered, attribution: WorkspaceAttribution.Registered }
    }
  }

  const inferred = deepestContaining(cwdKey(sessionCwd(item)), workspaces)
  if (inferred === undefined) return { workspace: null, attribution: WorkspaceAttribution.None }
  return { workspace: inferred, attribution: WorkspaceAttribution.Inferred }
}

/**
 * The workspace that owns a cwd: exact path first, then the deepest containing
 * one.
 * The host only attaches a created session to a workspace when the request
 * carries a `workspaceId`, so `session_create` resolves a cwd target through
 * this rule. Workspaces without a non-empty string id are skipped: the host
 * cannot attach a session to them.
 */
export function workspaceForCwd(
  cwd: string,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceSummary | undefined {
  const key = cwdKey(cwd)
  if (key === '') return undefined

  const identified = workspaces.filter(hasWorkspaceId)
  const exact = identified.find((workspace) => cwdKey(workspace.path) === key)
  if (exact !== undefined) return exact
  return deepestContaining(key, identified)
}

/** True when the workspace carries the id the host can attach a session to. */
function hasWorkspaceId(workspace: WorkspaceSummary): workspace is IdentifiedWorkspace {
  return typeof workspace.id === 'string' && workspace.id.trim() !== ''
}

/**
 * The deepest workspace whose path contains `key` (a comparison key).
 *
 * A parent workspace is listed before its nested ones, so the longest path is
 * the most specific owner.
 */
function deepestContaining(
  key: string,
  workspaces: readonly WorkspaceSummary[],
): WorkspaceSummary | undefined {
  if (key === '') return undefined
  return deepest(
    workspaces.filter((workspace) => {
      const root = cwdKey(workspace.path)
      return root !== '' && isWithinPath(key, root)
    }),
  )
}

/** The candidate with the longest path, falling back to registry order on ties. */
function deepest(candidates: readonly WorkspaceSummary[]): WorkspaceSummary | undefined {
  let best: WorkspaceSummary | undefined
  let bestLength = -1
  for (const candidate of candidates) {
    const length = cwdKey(candidate.path).length
    if (best === undefined || length > bestLength) {
      best = candidate
      bestLength = length
    }
  }
  return best
}
