/**
 * Applying the optional changes of `session_create` / `session_update`.
 *
 * The two tools differ in *what they decide* (which title/model/preset a call
 * means) but not in *how a change is applied*: each item is sent to the host on
 * its own, its own failure is captured as text, and the other items still run.
 * That half is stated once here, so adding a mutable field cannot leave one of
 * the two tools behind.
 *
 * The plan is already decided: resolution (`resolveModelSelection`,
 * `resolvePermissionSource`) and authorization stay in the callers, and nothing
 * here reads tool arguments or produces user-visible text.
 */
import type { SessionController } from '../host/contracts.js'
import { applyPermissionPreset } from '../host/permission.js'
import { ChangeKind } from '../shared/enums.js'
import { errorMessage } from '../shared/errors.js'
import type {
  ChangeView,
  HostContext,
  ModelSelection,
  ModelSelectionOutcome,
  PermissionOutcome,
  PermissionResolution,
} from '../shared/types.js'
import { permissionOutcome, rejectedPermissionOutcome } from './permission.js'

/**
 * A permission change the plugin refuses to send to the host.
 *
 * `session_create` validates the preset name against the host catalog before it
 * asks for anything; the refusal is part of the plan so the pipeline still owns
 * the "reported as a failed change" conversion.
 */
export interface PermissionRefusal {
  /** The preset the caller named. */
  readonly preset: string
  /** Why the plugin will not try it. */
  readonly error: string
}

/** The decided permission change: apply it, refuse it, or `null` for "not requested". */
export type PermissionChangeDecision = PermissionResolution | PermissionRefusal | null

/**
 * The changes one call decided to make to an existing session.
 *
 * Every field is independent: an empty title, a `null` model and a `null`
 * permission mean "leave that alone", and any combination is valid.
 */
export interface SessionChangePlan {
  /** The new title; `''` means "do not rename". */
  readonly title: string
  /** The resolved model change, or `null` when no model change is requested. */
  readonly model: ModelSelectionOutcome
  /** The resolved permission change, or `null` when none is requested. */
  readonly permission: PermissionChangeDecision
}

/** Per-call facts the pipeline needs but does not decide. */
export interface SessionChangeOptions {
  /** Aborts the one host call that accepts a signal (the `/permission` command). */
  readonly signal?: AbortSignal | undefined
}

/**
 * What happened to each requested change.
 *
 * `permission` is `undefined` when nothing decided the preset: unlike title and
 * model it also carries *why* the preset was chosen (`PermissionSource`), which
 * the create result explains.
 */
export interface SessionChangeOutcome {
  readonly title: ChangeView<string>
  readonly model: ChangeView<ModelSelection>
  readonly permission: PermissionOutcome | undefined
}

/**
 * Apply every requested change of `plan` to `sessionId`, one after the other.
 *
 * The changes are independent by contract: a rename failure still selects the
 * model, and a rejected preset still reports the title and model outcomes. The
 * order (title → model → permission) is the order the host must observe, because
 * a preset switched before the first turn has to be the one the first turn sees.
 */
export async function applySessionChanges(
  ctx: HostContext,
  controller: SessionController,
  sessionId: string,
  plan: SessionChangePlan,
  options: SessionChangeOptions = {},
): Promise<SessionChangeOutcome> {
  const title = await applyTitleChange(controller, sessionId, plan.title)
  const model = await applyModelChange(controller, sessionId, plan.model)
  const permission = await applyPermissionChange(ctx, sessionId, plan.permission, options.signal)
  return { title, model, permission }
}

/** Rename the session, reporting a host refusal instead of throwing it. */
async function applyTitleChange(
  controller: SessionController,
  sessionId: string,
  title: string,
): Promise<ChangeView<string>> {
  if (title === '') return { kind: ChangeKind.Skipped }
  try {
    await controller.rename({ sessionId, title })
    return { kind: ChangeKind.Applied, value: title }
  } catch (error) {
    return { kind: ChangeKind.Failed, error: errorMessage(error) }
  }
}

/** Select the decided model, reporting a host refusal instead of throwing it. */
async function applyModelChange(
  controller: SessionController,
  sessionId: string,
  decision: ModelSelectionOutcome,
): Promise<ChangeView<ModelSelection>> {
  if (decision === null) return { kind: ChangeKind.Skipped }
  if ('error' in decision) return { kind: ChangeKind.Failed, error: decision.error }

  const selection = decision.selection
  try {
    await controller.selectModel({ sessionId, ...selection })
    return { kind: ChangeKind.Applied, value: selection }
  } catch (error) {
    return { kind: ChangeKind.Failed, error: errorMessage(error) }
  }
}

/**
 * Switch the decided preset through the host command.
 *
 * A refusal decided by the caller is reported with the preset that was asked
 * for, and never reaches the host: applying a name the host does not advertise
 * could only produce the same rejection.
 */
async function applyPermissionChange(
  ctx: HostContext,
  sessionId: string,
  decision: PermissionChangeDecision,
  signal: AbortSignal | undefined,
): Promise<PermissionOutcome | undefined> {
  if (decision === null) return undefined
  if ('error' in decision) return rejectedPermissionOutcome(decision.preset, decision.error)

  const applied = await applyPermissionPreset(ctx, sessionId, decision.preset, signal)
  return permissionOutcome(decision, applied)
}
