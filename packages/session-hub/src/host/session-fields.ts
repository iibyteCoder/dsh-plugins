/**
 * How one field is read out of a host session projection.
 *
 * The host exposes the same session in several shapes (a listing row, a
 * session header, a live agent), and each field has its own precedence:
 * `cwd` falls back to `meta.cwd`, a title prefers the projection value, a
 * model hides under `modelSelection.next` before `lastUsed`. Those rules live
 * here and only here, so `session_list`, `session_get` and `session_status`
 * cannot read the same session differently.
 *
 * Kept apart from the modules that fetch or judge sessions: this file maps a
 * row to a value and imports nothing but the row types.
 */

import type { SessionIdentity, SessionSummary } from './contracts.js'

/** Session id of a listing row or session header. */
export function sessionIdOf(item: SessionIdentity): string {
  const id = item.sessionId ?? item.id
  return typeof id === 'string' ? id : ''
}

export function sessionCwd(item: SessionSummary): string {
  const cwd = item.cwd ?? item.meta?.cwd
  return typeof cwd === 'string' ? cwd : ''
}

export function sessionTitle(item: SessionSummary): string {
  const title = item.projections?.values?.title ?? item.title
  return typeof title === 'string' ? title : ''
}

/** A recorded model choice, narrowed to the strings a renderer can print. */
interface RecordedModelSelection {
  /** Provider route; `''` when the host recorded none. */
  readonly provider: string
  /** Provider-owned model id; always non-empty. */
  readonly model: string
}

/**
 * The model choice recorded for a session, or `undefined` when it has none.
 *
 * The projection's wire view nests two choices under `modelSelection`:
 * `{ lastUsed, next }`, where the host has already folded a recorded-but-unused
 * selection into `next` and falls back to `lastUsed` when there is none. `next`
 * is therefore the choice the session will actually use and wins; `lastUsed`
 * stays as the fallback for a projection that only carries that half. A choice
 * whose model is not a non-empty string is "no model": inventing one would be
 * worse than the `-` placeholder.
 */
function recordedModelSelection(item: SessionSummary): RecordedModelSelection | undefined {
  const selection = item.projections?.values?.modelSelection
  const record = selection?.next ?? selection?.lastUsed
  if (record === undefined || record === null) return undefined

  const model = record.model
  if (typeof model !== 'string' || model === '') return undefined
  const provider = record.provider
  return { provider: typeof provider === 'string' ? provider : '', model }
}

/** The model id of a session, or `''` (the MODEL column then renders `-`). */
export function sessionModel(item: SessionSummary): string {
  return recordedModelSelection(item)?.model ?? ''
}

/**
 * The model of a session prefixed with its provider, e.g. `topspeed/moxing-…`.
 *
 * The provider is optional in the projection, so a session that only carries a
 * model id is rendered as that id rather than as a dangling `/model`.
 */
export function sessionModelDetail(item: SessionSummary): string {
  const record = recordedModelSelection(item)
  if (record === undefined) return ''
  return record.provider === '' ? record.model : `${record.provider}/${record.model}`
}

export function sessionUpdatedAt(item: SessionSummary): unknown {
  return item.updatedAt ?? item.projections?.values?.updatedAt ?? item.createdAt
}
