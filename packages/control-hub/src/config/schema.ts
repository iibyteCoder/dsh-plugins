/**
 * The host-facing config schema.
 *
 * `Config` is the single source of truth for every knob the plugin accepts:
 * the profile's `cordis.patch.yml` is validated against it, the settings service
 * renders its editable form from it, and `config/resolve.ts` derives the runtime
 * settings from the same schema.
 *
 * The schema owns no literal of its own, in either dimension:
 *
 * - every numeric bound and default comes from `shared/limits.ts`, so a
 *   `min`/`max`/`default` here and the clamp in a tool can only change
 *   together;
 * - every closed vocabulary comes from `shared/enums.ts`, so the accepted
 *   spelling of `scope`, `confirm`, `status`, … is stated once for the schema,
 *   the tool layer and the tests;
 * - the per-tool key set is derived from `ToolName`, so the schema cannot offer
 *   a key the plugin does not register, nor miss one it does.
 *
 * ## Why the four policy nodes are volatile
 *
 * A field only appears in the settings service's form — and can only be written
 * through it — when the schema marks it volatile (`settings/src/schema.ts`,
 * `volatileForm`). Marking a node volatile changes what validation returns for
 * it: schemastery wraps it in a `Volatile` reference whose `get()` returns the
 * *current* snapshot, and the loader commits a later config into that same
 * reference instead of remounting the plugin. That is the whole hot-update
 * mechanism, so nothing here caches, versions or notifies: the reading side
 * (`config/live.ts`) only has to call `.get()` when it needs the values, and
 * `index.ts` decides when that is.
 *
 * Volatility is per *node*, not per field: schemastery forbids marking a field
 * inside a `dict` (the container would give it a wildcard path), and the
 * settings projection only recurses through `type === 'object'` nodes. `tools`
 * is therefore an object with one fixed key per tool rather than
 * `z.dict(ToolPolicy)`; each tool's own policy fields stay plain values that
 * travel inside the volatile node.
 *
 * `@deepseek-ai/schemastery` is provided by the DSH runtime resolution, so the
 * built plugin keeps one copy of the schema engine instead of bundling it. The
 * `Volatile` type is imported from cordis (which re-exports it from cosmokit)
 * and is erased at build time.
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
import type { Volatile } from '@deepseek-ai/cordis'

import {
  ConfirmPolicy,
  CreateTaskPolicy,
  CreateWorkspacePolicy,
  PermissionScope,
  PermissionTargets,
  StatusFilter,
  TOOL_NAMES,
  ToolName,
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
  SEARCH_DEFAULT_LIMIT,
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

/** Validated output of the `tools` node: one policy per tool, keyed by name. */
export type ToolPoliciesValues = Record<ToolName, ToolPolicyValues>

/** Validated output of the `ownership` node. */
export interface OwnershipValues {
  /** Whether a session this plugin creates is written to the owner index. */
  record: boolean
}

/** Validated output of the `permission` node. */
export interface PermissionConfigValues {
  inherit: boolean
  defaultPreset: string
}

/** Validated output of the `filters` node. */
export interface FiltersValues {
  allowWorkspaces: string[]
  denyWorkspaces: string[]
  allowSessions: string[]
  denySessions: string[]
}

/**
 * Validated output of {@link Config}.
 *
 * Every node is a live reference rather than a value snapshot: the host may
 * commit a new config into it while the plugin is running, so a consumer reads
 * `.get()` at the moment it needs the values (see `config/live.ts`).
 */
export interface ConfigValues {
  readonly tools: Volatile<ToolPoliciesValues>
  readonly ownership: Volatile<OwnershipValues>
  readonly permission: Volatile<PermissionConfigValues>
  readonly filters: Volatile<FiltersValues>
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
 * The historical default policy of each tool, as a deviation from
 * {@link ToolPolicy}.
 *
 * These are the only two tools that ever differed from the generic policy:
 * search has its own page size because the query backend returns one page, and
 * `session_update` has always allowed editing the caller's own session. Every
 * other tool restates nothing. Keeping the table here — attached to the schema
 * default of that tool — means a validated config already carries the policy
 * the plugin runs with, so the resolver has no second copy to drift from.
 */
export const TOOL_POLICY_DEFAULTS: Readonly<Record<ToolName, Partial<ToolPolicyValues>>> = {
  [ToolName.SessionList]: {},
  [ToolName.SessionGet]: {},
  [ToolName.SessionSearch]: { limit: SEARCH_DEFAULT_LIMIT },
  [ToolName.SessionCreate]: {},
  [ToolName.SessionUpdate]: { allowSelf: true },
  [ToolName.SessionClose]: {},
  [ToolName.SessionOpen]: {},
  [ToolName.SessionSend]: {},
  [ToolName.SessionWake]: {},
  [ToolName.SessionWait]: {},
  [ToolName.WorkspaceList]: {},
  [ToolName.WorkspaceCreate]: {},
  [ToolName.WorkspaceRename]: {},
  [ToolName.WorkspaceMove]: {},
  // Deleting a workspace registration and archiving a whole workspace are the
  // only workspace mutations that call for an explicit confirmation.
  [ToolName.WorkspaceDelete]: { confirm: ConfirmPolicy.Always },
  [ToolName.WorkspaceMoveSession]: {},
  [ToolName.WorkspacePinSession]: {},
  [ToolName.WorkspaceUnpinSession]: {},
  [ToolName.WorkspaceArchiveSessions]: { confirm: ConfirmPolicy.Always },
}

/** One tool's policy schema, carrying its own (empty) partial default. */
const DefaultToolPolicy = ToolPolicy.default(TOOL_POLICY_DEFAULTS[ToolName.SessionList])

/**
 * The per-tool policy schemas, keyed by the tool name vocabulary.
 *
 * `Object.fromEntries` cannot infer an enum-keyed map, so the one cast here
 * states the key set the map is built to; the drift test asserts the runtime
 * keys against `ToolName` as well, because a cast is a promise, not a proof.
 */
const TOOL_POLICY_SCHEMAS = Object.fromEntries(
  TOOL_NAMES.map((name) => [name, ToolPolicy.default(TOOL_POLICY_DEFAULTS[name])]),
) as Readonly<Record<ToolName, typeof DefaultToolPolicy>>

/**
 * The `tools` node: exactly one fixed key per {@link ToolName}.
 *
 * The key set is derived from the enum rather than written out again, so the
 * schema and the registry cannot drift. The shape is an object (not a dict)
 * because a dict has no fixed path: schemastery rejects a volatile field inside
 * one, and the settings projection does not descend into one.
 */
const ToolPolicies: Schemastery<Record<string, unknown>, ToolPoliciesValues> =
  z.object(TOOL_POLICY_SCHEMAS)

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

/**
 * The whole plugin config; an absent field always falls back to its default.
 *
 * The four nodes are marked volatile so the settings service can show and edit
 * them live; `.default({})` supplies the value an absent node means. The order
 * of `.default().volatile()` is deliberate and equivalent at runtime to
 * `.volatile().default()` — both end up `Volatile<T>` instead of
 * `Volatile<T | undefined>` — but reads as "a default, kept live".
 */
export const Config: Schemastery<Record<string, unknown>, ConfigValues> = z.object({
  tools: ToolPolicies.default({}).volatile(),
  ownership: z
    .object({
      record: z.boolean().default(true),
    })
    .default({})
    .volatile(),
  permission: PermissionConfig.default({}).volatile(),
  filters: z
    .object({
      allowWorkspaces: z.array(z.string()).default([]),
      denyWorkspaces: z.array(z.string()).default([]),
      allowSessions: z.array(z.string()).default([]),
      denySessions: z.array(z.string()).default([]),
    })
    .default({})
    .volatile(),
})
