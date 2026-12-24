/**
 * The strict workspace selector, and the two workspace questions built on it.
 *
 * A `workspace` argument used to be resolved by `findWorkspace`, which returns
 * the first record matching any signal. That is good enough for a listing filter
 * and wrong for a mutation: a title is a display label, so two records can share
 * it, and picking one of them would silently write to the wrong group. The
 * workspace tools therefore resolve strictly — id, then normalized path, then
 * case-insensitive title — and report *why* a needle did not resolve instead of
 * collapsing every miss into "no match".
 *
 * Pure functions only: no context, no IO, no rendered text, no copy. The tool
 * layer turns a result into a message; this module only decides.
 */
import type { ResolvedFilters } from '../config/resolve.js'
import type { WorkspaceSummary } from '../host/contracts.js'
import { workspaceForCwd } from '../host/workspace-lookup.js'
import { WorkspaceSelectorFailure } from '../shared/enums.js'
import { cwdKey } from '../shared/paths.js'
import { matchesAllowList } from './visibility.js'

/** One successful selection: exactly one workspace matched the needle. */
export interface WorkspaceSelected {
  readonly ok: true
  readonly workspace: WorkspaceSummary
}

/**
 * One failed selection.
 *
 * `candidates` is always present, so a renderer never has to re-run the match to
 * list an ambiguity: it holds the title hits for `Ambiguous` and is empty for the
 * other two reasons, which have nothing to show.
 */
export interface WorkspaceSelectorMiss {
  readonly ok: false
  readonly reason: WorkspaceSelectorFailure
  readonly candidates: readonly WorkspaceSummary[]
}

/** What resolving one `workspace` argument produced. */
export type WorkspaceSelectorResult = WorkspaceSelected | WorkspaceSelectorMiss

/**
 * Resolve one `workspace` argument, in a fixed priority order.
 *
 * 1. `id` — exact and case-sensitive: the registry's own identity.
 * 2. `cwdKey(path)` — the canonical path, compared case-insensitively and
 *    without trailing separators, which is how the host hands it out.
 * 3. `title` — case-insensitive, and only when it names one workspace: a title
 *    is a display label, so several hits are reported instead of guessed.
 *
 * The needle is trimmed first; an empty one is a parameter error rather than a
 * miss, because it cannot have been meant as an identifier.
 */
export function resolveWorkspaceSelector(
  workspaces: readonly WorkspaceSummary[],
  needle: string,
): WorkspaceSelectorResult {
  const wanted = needle.trim()
  if (wanted === '') return miss(WorkspaceSelectorFailure.EmptyNeedle)

  const byId = workspaces.find(
    (workspace) => typeof workspace.id === 'string' && workspace.id === wanted,
  )
  if (byId !== undefined) return selected(byId)

  const key = cwdKey(wanted)
  if (key !== '') {
    const byPath = workspaces.find((workspace) => cwdKey(workspace.path) === key)
    if (byPath !== undefined) return selected(byPath)
  }

  const title = wanted.toLowerCase()
  const byTitle = workspaces.filter(
    (workspace) => typeof workspace.title === 'string' && workspace.title.toLowerCase() === title,
  )
  if (byTitle.length > 1) return miss(WorkspaceSelectorFailure.Ambiguous, byTitle)

  const only = byTitle[0]
  return only === undefined ? miss(WorkspaceSelectorFailure.NotFound) : selected(only)
}

/**
 * Whether the configured filters let this workspace be read or targeted.
 *
 * Deny wins: a denied workspace can never be re-admitted by an allow list. An
 * empty allow list means "no allow restriction"; a non-empty one is a filter,
 * not a grant. This is the workspace half of {@link isSessionVisible}, stated
 * once so a workspace hidden from `session_list` is also hidden from the tools
 * that mutate it (contract D8).
 */
export function isWorkspaceVisible(
  workspace: WorkspaceSummary,
  filters: ResolvedFilters,
): boolean {
  if (matchesAllowList(workspace, filters.denyWorkspaces)) return false
  if (filters.allowWorkspaces.length === 0) return true
  return matchesAllowList(workspace, filters.allowWorkspaces)
}

/**
 * The workspace the caller currently sits in, or `undefined` when none claims
 * its cwd.
 *
 * "The caller's current workspace" is defined once, here: the workspace whose
 * path owns the caller cwd (exact path first, deepest containing path
 * otherwise). The `[当前]` marker in `workspace_list` and the `non-owned`
 * confirm policy both ask this question, and neither may grow its own answer.
 */
export function callerWorkspaceOf(
  workspaces: readonly WorkspaceSummary[],
  callerCwd: string,
): WorkspaceSummary | undefined {
  return workspaceForCwd(callerCwd, workspaces)
}

/** One successful result, built in one place so the shape cannot drift. */
function selected(workspace: WorkspaceSummary): WorkspaceSelected {
  return { ok: true, workspace }
}

/** One failure, defaulting to "nothing to show" candidate list. */
function miss(
  reason: WorkspaceSelectorFailure,
  candidates: readonly WorkspaceSummary[] = [],
): WorkspaceSelectorMiss {
  return { ok: false, reason, candidates }
}
