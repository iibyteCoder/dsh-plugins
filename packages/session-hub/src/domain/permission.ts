/**
 * Permission-preset resolution.
 *
 * A newly created session can get its preset from four places, and only one of
 * them may win. The rule is stated once here so `session_create` and the tests
 * cannot disagree about which preset a request means, and so the create result
 * can say *why* it picked that one.
 */
import type { PermissionCatalog } from '../host/permission.js'
import { PermissionSource } from '../shared/enums.js'
import type {
  PermissionApplyResult,
  PermissionOutcome,
  PermissionRequest,
  PermissionResolution,
} from '../shared/types.js'

/**
 * Resolve which preset a new session should get, and why.
 *
 * Priority, highest first:
 *
 * 1. `permission_preset` — the caller named it;
 * 2. inheritance — the creating session's current preset;
 * 3. `permission.defaultPreset` — the configured fallback;
 * 4. nothing — the host's own default stays in charge (`preset: ''`).
 *
 * An explicit argument wins over inheritance even when inheritance is on: an
 * explicit request is a decision, inheritance is only a convenience.
 */
export function resolvePermissionSource(request: PermissionRequest): PermissionResolution {
  if (request.explicitPreset !== '') {
    return { source: PermissionSource.Explicit, preset: request.explicitPreset }
  }
  if (request.inherit && request.creatorPreset !== '') {
    return { source: PermissionSource.Inherited, preset: request.creatorPreset }
  }
  if (request.defaultPreset !== '') {
    return { source: PermissionSource.Default, preset: request.defaultPreset }
  }
  return { source: PermissionSource.Unspecified, preset: '' }
}

/**
 * The failure text for a preset name the host catalog does not advertise.
 *
 * The available names are part of the message on purpose: the preset list is
 * dynamic, so the caller can only correct the request when it is told what this
 * profile actually offers.
 */
export function unknownPresetMessage(
  catalog: PermissionCatalog | undefined,
  preset: string,
): string {
  const available = catalog === undefined ? [] : catalog.options.map((option) => option.value)
  if (available.length === 0) {
    return `unknown preset "${preset}"（无法读取宿主的权限预设目录）`
  }
  return `unknown preset "${preset}"；可选项: ${available.join(', ')}`
}

/**
 * The reported outcome of one resolved decision.
 *
 * `applied: false` keeps the reason, so a failed preset never looks like "no
 * preset was needed" in the create/update result.
 */
export function permissionOutcome(
  resolution: PermissionResolution,
  applied: PermissionApplyResult,
): PermissionOutcome {
  if (applied.ok) {
    return { source: resolution.source, preset: resolution.preset, applied: true }
  }
  return {
    source: resolution.source,
    preset: resolution.preset,
    applied: false,
    error: applied.message,
  }
}

/**
 * The outcome of a request the plugin refused to send to the host.
 *
 * The preset name is kept so the failure names what was asked for, and the
 * decision source stays `Explicit`: nobody else could have chosen it.
 */
export function rejectedPermissionOutcome(preset: string, error: string): PermissionOutcome {
  return { source: PermissionSource.Explicit, preset, applied: false, error }
}
