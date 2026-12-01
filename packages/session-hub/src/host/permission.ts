/**
 * Session permission presets, read and written through host services.
 *
 * A session's permission is a preset name that folds the sandbox mode and the
 * approval policy together. The host owns both directions:
 *
 * - read: the `permissions` projection exposes the current preset of a session,
 *   so a listing row is enough — a cold session never has to be loaded;
 * - write: the only supported channel is the host command `/permission
 *   <preset>`, which every UI uses as well. Executing that command for an agent
 *   therefore goes through the same validation and the same session events as a
 *   human switching the preset in the UI.
 *
 * The preset names are dynamic (they come from the composed
 * `@deepseek-ai/dsh-permission-presets` config), so this module never spells
 * one out: callers always read the catalog first.
 */
import { nonEmptyString } from '../shared/args.js'
import { HostService } from '../shared/enums.js'
import { errorMessage } from '../shared/errors.js'
import type { HostContext, PermissionApplyResult } from '../shared/types.js'
import type {
  Agents,
  CommandAgent,
  Commands,
  PermissionCatalogValue,
  PermissionPresets,
  SessionAgentResolver,
  SessionSummary,
} from './contracts.js'
import { serviceOf } from './services.js'

/** One selectable preset, normalized from the host catalog entry. */
export interface PermissionCatalogOption {
  readonly value: string
  readonly name: string
  readonly description?: string
}

/** The selectable presets of the running profile. */
export interface PermissionCatalog {
  readonly options: readonly PermissionCatalogOption[]
  readonly defaultPreset: string
}

/** How the plugin addresses the host command: `/<name> <preset>`. */
const PERMISSION_COMMAND = '/permission'

/** What a profile without the host permission command can promise: nothing. */
const NO_PERMISSION_COMMAND = `the host offers no ${PERMISSION_COMMAND} command`

/**
 * The presets this profile offers, or `undefined` when the host cannot say.
 *
 * A profile may not compose the preset service at all, and a broken one may
 * throw; both mean "the plugin cannot promise a name is valid", which is
 * different from "no presets exist".
 */
export function readPermissionCatalog(ctx: HostContext): PermissionCatalog | undefined {
  const service = serviceOf(ctx, HostService.PermissionPresets) as PermissionPresets | undefined
  if (service === undefined || service === null || typeof service.catalog !== 'function') {
    return undefined
  }
  try {
    return normalizeCatalog(service.catalog())
  } catch {
    return undefined
  }
}

/** Narrow the host payload to the strings a tool may pass back to the host. */
function normalizeCatalog(raw: PermissionCatalogValue): PermissionCatalog {
  const entries = Array.isArray(raw?.options) ? raw.options : []
  const options: PermissionCatalogOption[] = []
  for (const entry of entries) {
    const value = nonEmptyString(entry?.value)
    if (value === '') continue
    const name = nonEmptyString(entry?.name)
    const description = nonEmptyString(entry?.description)
    options.push({
      value,
      name: name === '' ? value : name,
      ...(description === '' ? {} : { description }),
    })
  }
  return { options, defaultPreset: nonEmptyString(raw?.defaultPreset) }
}

/**
 * The permission preset a session currently uses, or `''` when unknown.
 *
 * The value lives on the listing row's `permissions` projection, so both read
 * tools and the inheritance rule read the same field a UI sees.
 */
export function currentPresetOf(item: SessionSummary): string {
  return nonEmptyString(item.projections?.values?.permissions?.currentValue)
}

/** Whether the host catalog advertises `name` as a selectable preset. */
export function isKnownPreset(catalog: PermissionCatalog | undefined, name: string): boolean {
  if (catalog === undefined || name === '') return false
  return catalog.options.some((option) => option.value === name)
}

/**
 * Switch one session to `preset` through the host `/permission` command.
 *
 * Every failure is returned, never thrown: the caller has already created or
 * located the session, so a rejected preset must be reported without undoing
 * anything. The agent is resolved live-first because a running session is the
 * normal case; a cold session is resumed through the controller, which is what
 * the host's own UI path does.
 */
export async function applyPermissionPreset(
  ctx: HostContext,
  sessionId: string,
  preset: string,
  signal?: AbortSignal,
): Promise<PermissionApplyResult> {
  const commands = serviceOf(ctx, HostService.Commands) as Commands | undefined
  if (commands === undefined || commands === null || typeof commands.execute !== 'function') {
    return { ok: false, message: NO_PERMISSION_COMMAND }
  }

  const agent = await resolveCommandAgent(ctx, sessionId)
  if (agent === undefined || agent === null) {
    return { ok: false, message: `session "${sessionId}" has no live agent to run a command against` }
  }

  try {
    // The host command layer dereferences the signal unconditionally, so an
    // expired tool signal must be replaced by a fresh, never-aborted one.
    const execution = await commands.execute(
      agent,
      `${PERMISSION_COMMAND} ${preset}`,
      [],
      signal ?? new AbortController().signal,
    )
    if (execution === undefined) {
      return { ok: false, message: NO_PERMISSION_COMMAND }
    }
    const text = typeof execution.result?.text === 'string' ? execution.result.text : ''
    if (execution.result?.kind === 'success') return { ok: true, message: text }
    return { ok: false, message: text === '' ? 'the host rejected the preset' : text }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

/**
 * The agent a host command must run against: the live one, else a resumed one.
 *
 * Both lookups are guarded: a throwing registry or a session that no longer
 * exists is a reported failure, not an exception out of a tool.
 */
async function resolveCommandAgent(
  ctx: HostContext,
  sessionId: string,
): Promise<CommandAgent | undefined> {
  const agents = serviceOf(ctx, HostService.Agents) as Agents | undefined
  try {
    const live = agents?.get?.(sessionId)
    if (live !== undefined && live !== null) return live
  } catch {
    // Fall through: the controller may still resume the session.
  }

  const controller = serviceOf(ctx, HostService.SessionController) as
    | SessionAgentResolver
    | undefined
  if (
    controller === undefined ||
    controller === null ||
    typeof controller.resolveAgent !== 'function'
  ) {
    return undefined
  }
  try {
    const resolved = await controller.resolveAgent(sessionId)
    return resolved?.agent ?? undefined
  } catch {
    return undefined
  }
}
