/**
 * The session listing as the read tools consume it, plus one exact read.
 *
 * Every host read of a session goes through here, so the loose shapes the host
 * returns (`undefined` listings, a promise-shaped legacy registry, borrowed
 * observations that pin a cold session) are normalized at this boundary and no
 * caller has to defend against them: `listSessionItems`, `findSessionItem` and
 * `readSessionTitles` hand back arrays and maps, `readSessionSnapshot` hands
 * back a header and an event array.
 *
 * Title completion lives here with the listing rather than in the tools: it is
 * the same read model every other listing question uses.
 */

import { HostService } from '../shared/enums.js'
import { errorMessage } from '../shared/errors.js'
import type { HostContext } from '../shared/types.js'
import type {
  LiveSession,
  SessionController,
  SessionListValue,
  SessionObservation,
  SessionQueryService,
  SessionSummary,
} from './contracts.js'
import { readServices, serviceOf } from './services.js'
import { sessionIdOf, sessionTitle } from './session-fields.js'

/** The host listing, normalized to an array. */
export async function listSessionItems(
  controller: SessionController,
  signal?: AbortSignal,
): Promise<readonly SessionSummary[]> {
  // The host declares a cancellation signal as the second positional argument
  // of `list`. Callers without one still pass the slot explicitly: the current
  // implementation tolerates `undefined`, but that tolerance is an internal
  // detail and is not guaranteed.
  const listing: SessionListValue | undefined = await controller.list({}, signal)
  const items = listing?.items
  return Array.isArray(items) ? (items as readonly SessionSummary[]) : []
}

/** Find one row in the host listing; a missing controller or a failure yields `undefined`. */
export async function findSessionItem(
  controller: SessionController | undefined,
  id: string,
  signal?: AbortSignal,
): Promise<SessionSummary | undefined> {
  if (controller === undefined || typeof controller.list !== 'function') return undefined
  try {
    const items = await listSessionItems(controller, signal)
    return items.find((item) => sessionIdOf(item) === id)
  } catch {
    signal?.throwIfAborted()
    return undefined
  }
}

/**
 * Session id → title projection.
 *
 * Search hits carry no title, so `session_search` completes them from this one
 * read model instead of inventing a second listing. A missing controller or a
 * failing listing yields an empty map: a title is enrichment, not a reason to
 * fail the search.
 */
export async function readSessionTitles(
  ctx: HostContext,
): Promise<ReadonlyMap<string, string>> {
  const controller = serviceOf(ctx, HostService.SessionController) as
    | SessionController
    | null
    | undefined
  if (controller === undefined || controller === null) return new Map()

  let items: readonly SessionSummary[]
  try {
    items = await listSessionItems(controller)
  } catch {
    return new Map()
  }

  const titles = new Map<string, string>()
  for (const item of items) {
    const id = sessionIdOf(item)
    if (id === '') continue
    const title = sessionTitle(item)
    if (title !== '') titles.set(id, title)
  }
  return titles
}

/** One exact read of a session: its durable header and committed events. */
export interface SessionSnapshot {
  readonly header: Record<string, unknown>
  readonly events: readonly unknown[]
}

function isLiveSession(value: unknown): value is LiveSession {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { readonly snapshotEvents?: unknown }).snapshotEvents === 'function'
  )
}

/** Release one borrowed observation; the host pins a cold read until disposal. */
function releaseObservation(observation: SessionObservation): void {
  observation[Symbol.dispose]?.()
}

/**
 * Read one session's header and events through the host's own session reads.
 *
 * A live session is read from the session store, which is the cheapest exact
 * view and never touches persistence. A session that is not resident is read
 * through `sessionQuery.observeSession` with projections disabled: this tool
 * renders the log, not projection state, so computing it would be wasted work.
 *
 * Failures are thrown with the host's original message instead of being
 * flattened into "not found": the caller has to report what actually broke.
 */
export async function readSessionSnapshot(
  ctx: HostContext,
  sessionId: string,
  signal?: AbortSignal,
): Promise<SessionSnapshot> {
  const failures: string[] = []

  try {
    const live = readServices(ctx).sessions?.get?.(sessionId)
    if (live !== undefined && live !== null) {
      if (!isLiveSession(live)) {
        throw new Error(`live session "${sessionId}" exposes no event snapshot`)
      }
      // `snapshotEvents()` is @deprecated on the host: existing calls may stay
      // for now, but new ones are prohibited. This live fast path is the last
      // call site; migrating it to `sessionQuery` is tracked as follow-up work.
      const events: unknown = live.snapshotEvents()
      return { header: live.header, events: Array.isArray(events) ? events : [] }
    }
  } catch (error) {
    failures.push(errorMessage(error))
  }

  const query = serviceOf(ctx, HostService.SessionQuery) as SessionQueryService | undefined
  if (query !== undefined && query !== null && typeof query.observeSession === 'function') {
    try {
      const observation = await query.observeSession(sessionId, {
        projectionMode: 'none',
        ...(signal === undefined ? {} : { signal }),
      })
      if (observation === undefined || observation === null || typeof observation !== 'object') {
        throw new Error(`session "${sessionId}" read returned no snapshot`)
      }
      try {
        const events: unknown = observation.events
        return { header: observation.header, events: Array.isArray(events) ? events : [] }
      } finally {
        releaseObservation(observation)
      }
    } catch (error) {
      failures.push(errorMessage(error))
    }
  }

  const lastFailure = failures[failures.length - 1]
  if (lastFailure !== undefined) throw new Error(lastFailure)
  throw new Error(
    `session "${sessionId}" cannot be read: neither the session store nor the session query service is available`,
  )
}
