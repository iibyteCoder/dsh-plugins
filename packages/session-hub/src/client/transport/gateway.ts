/**
 * The config page's only connection to the Host settings document.
 *
 * `transport/settings.ts` states *what* the page needs (a snapshot, a
 * subscription, one batched save, a reload). This module supplies it from the
 * two services the Host exposes to a browser plugin:
 *
 * - `ctx.configForms.get(namespace)` — the per-namespace form: values, the
 *   composition base, the raw user layer, the revision fence, writability.
 * - the shared describe mirror behind `ctx.configForms.describe()` — the only
 *   place the serialized schema rides, and the only place the reason for a
 *   missing namespace exists (see the module comment in `settings.ts`).
 *
 * Both are reached through {@link SettingsHostBridge}: a seam of plain
 * interfaces naming exactly the slice this page calls. `transport/host.ts`
 * implements it against a real `ctx`; the tests implement it with a fake. That
 * split is the point — the mapping below (three-state derivation, schema
 * rehydration, failure classification, conflict recovery) is the part that
 * silently goes wrong, so it is a pure unit under test rather than a layer that
 * can only be exercised by a browser and a restart.
 *
 * ## Why the wire is called instead of `form.mutate`
 *
 * `ConfigForm.mutate` answers `true`/`false` and folds the answer into the
 * mirror, but it discards *why* a write failed. The page has to tell "your
 * draft is stale, re-read" from "the Host refused this value", which are two
 * different messages and two different next actions. Calling
 * `remote.settings.mutate` directly keeps `error.code` (`settings/conflict`
 * vs `settings/rejected`), and the answer it returns carries the namespace's
 * new view, which this module folds back into the mirror itself — so a save is
 * still one wire call and one render.
 *
 * Nothing here touches React, the DOM, or `ctx`: every function is pure or
 * drives the injected bridge.
 */
import { normalizeSchemaNode, type ConfigNode } from '../model/schema-tree.js'
import {
  SaveOutcomeKind,
  SettingsStatus,
  type MutateOp,
  type SaveOutcome,
  type SettingsGateway,
  type SettingsSnapshot,
} from './settings.js'

/** The status spellings `ConfigFormSnapshot.status` uses. */
export enum HostFormStatus {
  /** No accepted section yet; the mirror has not answered. */
  Loading = 'loading',
  /** The namespace is served and its value decoded. */
  Ready = 'ready',
  /** The Host serves settings but not this namespace (plugin disabled or absent). */
  Unavailable = 'unavailable',
}

/** One snapshot of a namespace form, in the shape the form service reports. */
export interface HostFormSnapshot {
  /** What the form service reports. */
  readonly status: HostFormStatus
  /** The schema-resolved section value. */
  readonly value: unknown
  /** The composition layer the value resolves over: what an `unset` restores. */
  readonly base: unknown
  /** The raw user section; a field's presence marks it overridden. */
  readonly user: unknown
  /** Revision fencing the next write; undefined before the first Host view. */
  readonly revision: number | undefined
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
}

/** The form service's read and subscribe face. */
export interface SettingsFormSource {
  /**
   * @returns the current snapshot (stable reference until the next change).
   */
  getSnapshot(): HostFormSnapshot
  /**
   * @param listener - invoked after each snapshot change.
   * @returns the disposer that stops the subscription.
   */
  subscribe(listener: () => void): () => void
}

/** One namespace row of the shared describe mirror, as this page reads it. */
export interface HostNamespaceView {
  /** Namespace key (the profile entry id). */
  readonly ns: string
  /** Serialized schemastery `{ uid, refs }` envelope; rehydrate before walking it. */
  readonly schema: unknown
  /** Monotonic revision of the raw entry configuration. */
  readonly revision: number
}

/** The describe answer as the mirror holds it. */
export interface HostDescribeView {
  /** One row per namespace the Host serves. */
  readonly namespaces: readonly HostNamespaceView[]
  /** Whether the settings provider accepts writes. */
  readonly writable: boolean
}

/** The shared mirror's snapshot, in the shape the describe face reports. */
export interface HostMirrorSnapshot {
  /** `idle` (no answer held, no read running), `loading`, or `ready`. */
  readonly status: string
  /** The last good describe answer; undefined until the first success. */
  readonly view: HostDescribeView | undefined
  /** The latest refresh failure message; cleared by the next success. */
  readonly error: string | null
}

/** The mirror's read and subscribe face. */
export interface SettingsMirrorSource {
  /**
   * @returns the current mirror snapshot (stable reference until the next change).
   */
  getSnapshot(): HostMirrorSnapshot
  /**
   * @param listener - invoked after each snapshot change.
   * @returns the disposer that stops the subscription.
   */
  subscribe(listener: () => void): () => void
}

/** The failure shape one remote call answers with. */
export interface RemoteFailure {
  /** Wire error code, such as `settings/conflict`. */
  readonly code: string
  /** Provider-supplied reason, when the Host sends one. */
  readonly message?: string
}

/** One remote call's answer, as the typert remote client spells it. */
export type RemoteAnswer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: RemoteFailure }

/** The two failure codes this page distinguishes; every other code is a failed call. */
enum SettingsFailureCode {
  /** The revision fence is stale: the draft is out of date, not wrong. */
  Conflict = 'settings/conflict',
  /** The provider refused the value: the draft is wrong, not stale. */
  Rejected = 'settings/rejected',
}

/** Turns one serialized schema envelope into a live schemastery node. */
export type SchemaRehydrator = (serialized: unknown) => unknown

/**
 * Everything this page needs from the Host, as one injectable seam.
 *
 * A real implementation lives in `transport/host.ts`; tests supply a fake, which
 * is why no method here mentions `ctx`, cordis, or a Host package.
 */
export interface SettingsHostBridge {
  /** Namespace key the form, the writes, and the mirror rows are addressed by. */
  readonly namespace: string
  /** The namespace form: values, base, user layer, revision, writability. */
  readonly form: SettingsFormSource
  /** The shared describe mirror: the schema, and the reason a namespace is missing. */
  readonly mirror: SettingsMirrorSource
  /**
   * @param serialized - one `schema` value from the mirror.
   * @returns the live node (`ctx.settingsSchema.rehydrate`); may throw on a malformed envelope.
   */
  rehydrate(serialized: unknown): unknown
  /**
   * Submit one batch of edits (`ctx.remote.settings.mutate`).
   * @param ops - the save plan's ops.
   * @param revision - the revision fence.
   * @returns the namespace's new view on success, or the failure code.
   */
  mutate(ops: readonly MutateOp[], revision: number): Promise<RemoteAnswer>
  /**
   * Re-read every namespace (`ctx.remote.settings.describe`), answering with
   * this page's own row so a reload needs no shape walk here.
   * @returns the namespace's view, or the failure code.
   */
  describe(): Promise<RemoteAnswer>
  /**
   * Fold one namespace view into the shared mirror (`describe().acceptView`),
   * which re-derives every form without a second wire read.
   * @param view - the view a write or a re-read answered with.
   */
  acceptView(view: unknown): void
  /**
   * Reset the whole section to its defaults in one call
   * (`ctx.remote.settings.replace(namespace, {}, revision)`); absent when the
   * Host has no `replace` endpoint.
   */
  readonly resetSection?: ((revision: number) => Promise<RemoteAnswer>) | undefined
}

/** The gateway the page is handed: the card-3a interface plus what this card adds. */
export interface SettingsGatewayFace extends SettingsGateway {
  /**
   * @returns the namespace's normalized schema tree, or `undefined` while the
   * mirror has not answered.
   */
  schema(): ConfigNode | undefined
  /**
   * @returns whether the Host can reset the whole section in one call.
   */
  canReplace(): boolean
  /**
   * Reset the whole section to its defaults.
   * @param revision - the revision fence.
   * @returns the outcome, or `undefined` when the Host has no `replace` endpoint
   * (the caller then falls back to unsetting every field).
   */
  replaceAll(revision: number): Promise<SaveOutcome | undefined>
  /** Stop observing the form and the mirror. */
  dispose(): void
}

/** The parts of a {@link SettingsSnapshot} that do not depend on availability. */
interface SnapshotParts {
  /** The value in effect. */
  readonly value: unknown
  /** The layer beneath the user's overrides. */
  readonly base: unknown
  /** The raw user section. */
  readonly user: unknown
  /** The revision fence; `0` before the first Host view. */
  readonly revision: number
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
}

/** Why the Host serves settings but not this plugin's namespace. */
const NAMESPACE_ABSENT_REASON = 'the Host serves settings but not this plugin namespace'

/**
 * Assemble one snapshot, keeping an absent reason absent.
 * @param status - the derived status.
 * @param parts - the availability-independent fields.
 * @param reason - why the form is unusable, when it is.
 * @returns the snapshot the page renders from.
 */
function snapshotOf(status: SettingsStatus, parts: SnapshotParts, reason: string | undefined): SettingsSnapshot {
  return reason === undefined
    ? { status, ...parts }
    : { status, ...parts, error: reason }
}

/**
 * Find this plugin's row in a mirror snapshot.
 * @param mirror - the mirror snapshot.
 * @param namespace - namespace key.
 * @returns the row, or `undefined` while the mirror has no answer for it.
 */
function namespaceView(mirror: HostMirrorSnapshot, namespace: string): HostNamespaceView | undefined {
  const rows = mirror.view?.namespaces ?? []
  for (const row of rows) if (row.ns === namespace) return row
  return undefined
}

/**
 * Derive the page's snapshot from the form and the mirror.
 *
 * The mirror decides the two cases the form cannot report: a namespace the Host
 * does not serve at all, and a deployment without a `settings` service. In both
 * the form stays `loading` forever, so `status` alone would render a skeleton
 * that never resolves (see `settings.ts`).
 * @param namespace - namespace key.
 * @param form - the form snapshot.
 * @param mirror - the mirror snapshot.
 * @returns the snapshot the page renders from.
 */
export function readSettingsSnapshot(
  namespace: string,
  form: HostFormSnapshot,
  mirror: HostMirrorSnapshot,
): SettingsSnapshot {
  const parts: SnapshotParts = {
    value: form.value,
    base: form.base,
    user: form.user,
    revision: form.revision ?? 0,
    writable: form.writable,
  }
  if (form.status === HostFormStatus.Ready) return snapshotOf(SettingsStatus.Ready, parts, undefined)
  if (form.status === HostFormStatus.Unavailable) {
    return snapshotOf(SettingsStatus.Unavailable, parts, mirror.error ?? undefined)
  }
  // Still loading: only the mirror can say whether an answer is ever coming.
  if (mirror.view !== undefined && namespaceView(mirror, namespace) === undefined) {
    return snapshotOf(SettingsStatus.Unavailable, parts, NAMESPACE_ABSENT_REASON)
  }
  if (mirror.view === undefined && mirror.error !== null) {
    return snapshotOf(SettingsStatus.Unavailable, parts, mirror.error)
  }
  return snapshotOf(SettingsStatus.Loading, parts, undefined)
}

/**
 * Rehydrate and normalize the namespace schema.
 *
 * A malformed envelope is treated as "no schema" rather than as an error: the
 * page then renders the unavailable line, where a throw on the render path would
 * blank the whole slot entry.
 * @param namespace - namespace key.
 * @param mirror - the mirror snapshot.
 * @param rehydrate - the Host's schema rehydrator.
 * @returns the normalized tree, or `undefined` when no readable schema is held.
 */
export function readSettingsSchema(
  namespace: string,
  mirror: HostMirrorSnapshot,
  rehydrate: SchemaRehydrator,
): ConfigNode | undefined {
  const view = namespaceView(mirror, namespace)
  if (view === undefined || view.schema === undefined) return undefined
  try {
    return normalizeSchemaNode(rehydrate(view.schema))
  } catch {
    return undefined
  }
}

/**
 * Classify one failed remote call.
 * @param error - the failure the wire answered with.
 * @returns the page-level outcome, with the provider's reason when there is one.
 */
function failedOutcome(error: RemoteFailure): SaveOutcome {
  const message = error.message
  if (error.code === SettingsFailureCode.Conflict) {
    return message === undefined ? { kind: SaveOutcomeKind.Conflict } : { kind: SaveOutcomeKind.Conflict, message }
  }
  if (error.code === SettingsFailureCode.Rejected) {
    return message === undefined ? { kind: SaveOutcomeKind.Rejected } : { kind: SaveOutcomeKind.Rejected, message }
  }
  return message === undefined
    ? { kind: SaveOutcomeKind.TransportFailed }
    : { kind: SaveOutcomeKind.TransportFailed, message }
}

/**
 * Map one remote write answer onto the page's four terminal outcomes.
 * @param answer - the wire answer.
 * @returns the outcome; a conflict or a rejection is an outcome, not a throw.
 */
export function saveOutcomeOf(answer: RemoteAnswer): SaveOutcome {
  return answer.ok ? { kind: SaveOutcomeKind.Applied } : failedOutcome(answer.error)
}

/**
 * The message of one thrown value.
 * @param error - a thrown value.
 * @returns its message, or its text form.
 */
function thrownMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Build the page's gateway over one bridge.
 *
 * The published snapshot is derived on every form or mirror notification and
 * after every write, so the page never has to sequence reads itself. A save
 * folds its answer into the mirror (`acceptView`), which re-derives the form and
 * publishes — one wire call per save, one render per answer.
 * @param bridge - the Host seam; see `transport/host.ts` for the real one.
 * @returns the gateway the configuration section renders from.
 */
export function createSettingsGateway(bridge: SettingsHostBridge): SettingsGatewayFace {
  const listeners = new Set<() => void>()
  let disposed = false
  let schemaSource: HostMirrorSnapshot | undefined
  let schemaNode: ConfigNode | undefined
  let snapshot: SettingsSnapshot

  /**
   * Re-derive the snapshot and the schema, then notify every subscriber.
   * @param force - re-derive the schema even when the mirror snapshot is unchanged.
   */
  const publish = (force = false): void => {
    if (disposed) return
    const mirror = bridge.mirror.getSnapshot()
    if (force || mirror !== schemaSource) {
      schemaSource = mirror
      schemaNode = readSettingsSchema(bridge.namespace, mirror, bridge.rehydrate)
    }
    snapshot = readSettingsSnapshot(bridge.namespace, bridge.form.getSnapshot(), mirror)
    for (const listener of [...listeners]) listener()
  }

  /**
   * Re-read the Host after a stale fence, so the page shows the new revision.
   * A failed re-read leaves the held snapshot untouched: the notice the page
   * already shows is the whole truth.
   */
  const reloadFromHost = async (): Promise<void> => {
    let answer: RemoteAnswer
    try {
      answer = await bridge.describe()
    } catch {
      return
    }
    if (disposed) return
    if (answer.ok && answer.value !== undefined) bridge.acceptView(answer.value)
    publish()
  }

  /**
   * Submit one write and classify its answer.
   * @param submit - the bridge call that crosses the wire.
   * @returns the outcome; a throw is a transport failure, never an exception.
   */
  const write = async (submit: () => Promise<RemoteAnswer>): Promise<SaveOutcome> => {
    let answer: RemoteAnswer
    try {
      answer = await submit()
    } catch (error) {
      return { kind: SaveOutcomeKind.TransportFailed, message: thrownMessage(error) }
    }
    const outcome = saveOutcomeOf(answer)
    if (outcome.kind === SaveOutcomeKind.Applied) {
      if (answer.ok) bridge.acceptView(answer.value)
      publish()
      return outcome
    }
    if (outcome.kind === SaveOutcomeKind.Conflict) await reloadFromHost()
    return outcome
  }

  const stopForm = bridge.form.subscribe(() => { publish() })
  const stopMirror = bridge.mirror.subscribe(() => { publish() })
  publish(true)

  return {
    snapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return (): void => { listeners.delete(listener) }
    },
    save: async (ops, revision) => await write(async () => await bridge.mutate(ops, revision)),
    reload: () => { void reloadFromHost() },
    schema: () => schemaNode,
    canReplace: () => bridge.resetSection !== undefined,
    replaceAll: async (revision) => {
      const reset = bridge.resetSection
      if (reset === undefined) return undefined
      return await write(async () => await reset(revision))
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      stopForm()
      stopMirror()
      listeners.clear()
    },
  }
}
