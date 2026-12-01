/**
 * The status rules of a session, and the reads they need.
 *
 * `archived > running > blank > idle` is stated exactly once here. `blank`
 * (created but never ran) has to survive an agent being loaded, and both read
 * tools consult this module, so a session cannot be `blank` in `session_list`
 * and `idle` in `session_get`. `resolveSessionState` performs the reads the
 * rule needs; the rule itself stays pure.
 */

import { SessionStatus } from '../shared/enums.js'
import type { SessionController, SessionSummary } from './contracts.js'
import { currentPresetOf } from './permission.js'
import type { HostServices } from './services.js'
import { sessionIdOf, sessionModelDetail } from './session-fields.js'
import { findSessionItem } from './session-store.js'
import { isArchived } from './workspace-lookup.js'

/**
 * The one status rule: archived > running > blank > idle.
 *
 * `blank` means "created but never ran", which is a distinct state from `idle`
 * and must survive an agent being loaded for the session. Both read tools call
 * this function, so a session can never be `blank` in `session_list` and `idle`
 * in `session_get`.
 *
 * The listing row is authoritative whenever it exists. The live agent status is
 * a fallback for a session the listing does not know (a listing that failed, or
 * a controller the profile does not provide), and `unknown` is what remains.
 */
export function statusOf(
  item: SessionSummary | undefined,
  agentStatus: string,
  archived: boolean,
): SessionStatus {
  if (archived) return SessionStatus.Archived
  if (item?.running === true || agentStatus === SessionStatus.Running) return SessionStatus.Running
  if (item?.blank === true) return SessionStatus.Blank
  if (item !== undefined) return SessionStatus.Idle
  if (agentStatus !== '') return toSessionStatus(agentStatus)
  return SessionStatus.Unknown
}

/** Status of a listing row, with the archived projection taking precedence. */
export function sessionStatus(item: SessionSummary, archived: ReadonlySet<string>): SessionStatus {
  return statusOf(item, '', archived.has(sessionIdOf(item)))
}

function toSessionStatus(value: string): SessionStatus {
  switch (value) {
    case SessionStatus.Running:
      return SessionStatus.Running
    case SessionStatus.Idle:
      return SessionStatus.Idle
    case SessionStatus.Blank:
      return SessionStatus.Blank
    case SessionStatus.Archived:
      return SessionStatus.Archived
    default:
      return SessionStatus.Unknown
  }
}

function readAgentStatus(services: HostServices, id: string): string {
  try {
    const status: unknown = services.agents?.get?.(id)?.status
    return typeof status === 'string' ? status : ''
  } catch {
    return ''
  }
}

/**
 * The listing facts `session_get` renders about one session.
 *
 * All three come from the same listing row, so they are resolved together: one
 * read cannot disagree with itself, and the detail's `- status:` / `- model:` /
 * `- permission:` lines stay equal to what `session_list` prints for the same
 * session.
 */
export interface SessionReadState {
  readonly status: SessionStatus
  /** `provider/model` of the recorded choice; `''` when the session has none. */
  readonly model: string
  /** The permission preset; `''` when the host reports none. */
  readonly permission: string
}

/**
 * Resolve the status, model and permission of one session by id
 * (`session_get`).
 *
 * The status rule itself lives in `statusOf`; this function only performs the
 * reads that rule needs. Archiving is a profile-wide fact the listing cannot
 * see, while `blank` exists only on the listing row, so both are read — for an
 * archived session too, because the same row feeds the model and permission
 * lines.
 *
 * `findSessionItem` pulls the full listing on every call. That is a known cost
 * of this path, deliberately not optimized here.
 */
export async function resolveSessionState(
  services: HostServices,
  controller: SessionController | undefined,
  id: string,
): Promise<SessionReadState> {
  const item = await findSessionItem(controller, id)
  const agentStatus = readAgentStatus(services, id)
  return {
    status: statusOf(item, agentStatus, isArchived(services.workspaces, id)),
    model: item === undefined ? '' : sessionModelDetail(item),
    permission: item === undefined ? '' : currentPresetOf(item),
  }
}
