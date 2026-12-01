/**
 * The host-facing config schema.
 *
 * `Config` is the single source of truth for every knob the plugin accepts:
 * the profile's `cordis.patch.yml` is validated against it, and
 * `config/resolve.ts` derives the runtime settings from the same schema.
 *
 * The schema owns no literal of its own, in either dimension:
 *
 * - every numeric bound and default comes from `shared/limits.ts`, so a
 *   `min`/`max`/`default` here and the clamp in a tool can only change
 *   together;
 * - every closed vocabulary comes from `shared/enums.ts`, so the accepted
 *   spelling of `scope`, `confirm`, `status`, … is stated once for the schema,
 *   the tool layer and the tests.
 *
 * `@deepseek-ai/schemastery` is provided by the DSH runtime resolution, so the
 * built plugin keeps one copy of the schema engine instead of bundling it.
 *
 * The exported interfaces spell out the schema output once. `declaration`
 * emit needs named types here: schemastery's inferred object types reference
 * cosmokit's `Dict`, which would leak into the plugin's `.d.ts`. The
 * `Schemastery<Record<string, unknown>, …>` annotations therefore pin both
 * ends of every schema: the input is "an unvalidated profile object" — plain
 * `unknown` is not assignable in that position (TS2375 under
 * `exactOptionalPropertyTypes`), while `any` would also accept a number or a
 * string — and the output is the named interface, so a schema whose output
 * drifts from it fails to compile on the annotation line.
 */
import z from '@deepseek-ai/schemastery'

import {
  ConfirmPolicy,
  CreateTaskPolicy,
  CreateWorkspacePolicy,
  PermissionScope,
  PermissionTargets,
  StatusFilter,
  WakeDelivery,
} from '../shared/enums.js'
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_RECENT_MESSAGES,
  DEFAULT_TIMEOUT_MS,
  MAX_LIST_LIMIT,
  MAX_RECENT_MESSAGES,
  MAX_REPLY_CHARS,
  MAX_REPLY_MAX_CHARS,
  MAX_TIMEOUT_MS,
  MIN_LIST_LIMIT,
  MIN_RECENT_MESSAGES,
  MIN_REPLY_MAX_CHARS,
  MIN_TIMEOUT_MS,
} from '../shared/limits.js'

/** Validated output of one {@link ToolPolicy}. */
export interface ToolPolicyValues {
  enabled: boolean
  scope: PermissionScope
  targets: PermissionTargets
  confirm: ConfirmPolicy
  allowSelf: boolean
  allowArchived: boolean
  attribution: boolean
  whenRunning: WakeDelivery
  task: CreateTaskPolicy
  workspace: CreateWorkspacePolicy
  allowTitle: boolean
  allowModel: boolean
  limit: number
  recent: number
  status: StatusFilter
  timeoutMaxMs: number
  reply: boolean
  replyMaxChars: number
}

/** Validated output of {@link PermissionConfig}. */
export interface PermissionConfigValues {
  inherit: boolean
  defaultPreset: string
}

/** Validated output of {@link Config}. */
export interface ConfigValues {
  tools: Record<string, ToolPolicyValues>
  ownership: { record: boolean }
  permission: PermissionConfigValues
  filters: {
    allowWorkspaces: string[]
    denyWorkspaces: string[]
    allowSessions: string[]
    denySessions: string[]
  }
}

/** Policy applied to one tool; every field has a conservative default. */
export const ToolPolicy: Schemastery<Record<string, unknown>, ToolPolicyValues> = z.object({
  enabled: z.boolean().default(true),
  scope: z
    .union([PermissionScope.All, PermissionScope.Workspace, PermissionScope.Owned])
    .default(PermissionScope.All),
  targets: z.union([PermissionTargets.Owned, PermissionTargets.Any]).default(PermissionTargets.Any),
  confirm: z
    .union([ConfirmPolicy.Never, ConfirmPolicy.NonOwned, ConfirmPolicy.Always])
    .default(ConfirmPolicy.Never),
  allowSelf: z.boolean().default(false),
  allowArchived: z.boolean().default(false),
  attribution: z.boolean().default(true),
  whenRunning: z.union([WakeDelivery.Steer, WakeDelivery.Queue]).default(WakeDelivery.Steer),
  task: z
    .union([CreateTaskPolicy.Required, CreateTaskPolicy.Optional])
    .default(CreateTaskPolicy.Required),
  workspace: z
    .union([CreateWorkspacePolicy.Any, CreateWorkspacePolicy.Same, CreateWorkspacePolicy.Allowlist])
    .default(CreateWorkspacePolicy.Any),
  allowTitle: z.boolean().default(true),
  allowModel: z.boolean().default(true),
  limit: z.number().step(1).min(MIN_LIST_LIMIT).max(MAX_LIST_LIMIT).default(DEFAULT_LIST_LIMIT),
  recent: z
    .number()
    .step(1)
    .min(MIN_RECENT_MESSAGES)
    .max(MAX_RECENT_MESSAGES)
    .default(DEFAULT_RECENT_MESSAGES),
  status: z
    .union([
      StatusFilter.All,
      StatusFilter.Running,
      StatusFilter.Idle,
      StatusFilter.Blank,
      StatusFilter.Archived,
    ])
    .default(StatusFilter.All),
  timeoutMaxMs: z
    .number()
    .step(1)
    .min(MIN_TIMEOUT_MS)
    .max(MAX_TIMEOUT_MS)
    .default(DEFAULT_TIMEOUT_MS),
  reply: z.boolean().default(true),
  replyMaxChars: z
    .number()
    .step(1)
    .min(MIN_REPLY_MAX_CHARS)
    .max(MAX_REPLY_MAX_CHARS)
    .default(MAX_REPLY_CHARS),
})

/**
 * Whether a new session inherits the creating session's permission preset.
 *
 * `inherit` copies the caller's current preset, which is what makes a nested
 * session start with the authority its creator already had. `defaultPreset`
 * is the fallback when inheritance is off or the caller's preset cannot be
 * read; an empty name means the plugin does not touch the preset at all, so the
 * host's own default stays in charge. The preset names themselves are dynamic,
 * so `defaultPreset` is an open string validated against the host catalog at
 * call time rather than an enum here.
 */
export const PermissionConfig: Schemastery<Record<string, unknown>, PermissionConfigValues> = z.object({
  inherit: z.boolean().default(true),
  defaultPreset: z.string().default(''),
})

/** The whole plugin config; an absent field always falls back to its default. */
export const Config: Schemastery<Record<string, unknown>, ConfigValues> = z.object({
  tools: z.dict(ToolPolicy).default({}),
  ownership: z.object({ record: z.boolean().default(true) }).default({}),
  permission: PermissionConfig.default({}),
  filters: z.object({
    allowWorkspaces: z.array(z.string()).default([]),
    denyWorkspaces: z.array(z.string()).default([]),
    allowSessions: z.array(z.string()).default([]),
    denySessions: z.array(z.string()).default([]),
  }).default({}),
})
