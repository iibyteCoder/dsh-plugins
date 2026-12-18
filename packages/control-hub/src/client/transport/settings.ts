/**
 * The settings round-trip the config page needs, as interfaces only.
 *
 * The page does not call the Host directly. It reads one snapshot of the
 * plugin's config form, subscribes to changes, and submits one batch of ops per
 * save; everything about *how* those three things reach the Host — the
 * `configForms` service, the `remote.settings` wire call, revision conflict
 * recovery — stays behind this interface, so the page (and its tests) can run
 * against a fake.
 *
 * ## The three states are not the wire's three states
 *
 * The form service reports `loading` until the shared settings mirror answers.
 * When the deployment has no `settings` service at all, the mirror never answers
 * and the form stays `loading` **forever** — `ConfigFormController.derive()`
 * returns early while the mirror has no view. The reason then only exists on the
 * mirror itself (`status: 'idle'`, `error: <message>`). A page that trusted
 * `status` alone would show a skeleton forever instead of "this deployment has no
 * settings service".
 *
 * {@link SettingsSnapshot.error} is therefore part of the snapshot, not an extra:
 * the adapter folds the form's own error and the mirror's error into it, and
 * {@link settingsAvailability} is the one place that turns the pair into what
 * the page may do. Every consumer reads that derivation instead of re-deciding.
 *
 * Nothing here performs IO: the interface has no implementation in this module
 * on purpose (card 3a), and {@link settingsAvailability} is a pure function.
 */

/** Availability of the config form, as the form service reports it. */
export enum SettingsStatus {
  /** The snapshot has not arrived yet. */
  Loading = 'loading',
  /** The namespace is served and has a value. */
  Ready = 'ready',
  /** The Host serves settings, but not this namespace (plugin disabled or absent). */
  Unavailable = 'unavailable',
}

/** One snapshot of the plugin's config form. */
export interface SettingsSnapshot {
  /** What the form service itself reports. */
  readonly status: SettingsStatus
  /** The value in effect (schema defaults resolved through the composition base and the user layer). */
  readonly value: unknown
  /** The layer beneath the user's overrides, with defaults resolved: what an `unset` restores. */
  readonly base: unknown
  /** The raw user section; a field present here marks it overridden. */
  readonly user: unknown
  /** Monotonic revision of the raw entry configuration this snapshot was read at. */
  readonly revision: number
  /** Whether the settings provider accepts writes. */
  readonly writable: boolean
  /**
   * Why the form is not usable, when it is not.
   *
   * Merged from the form's own error and the settings mirror's error, so a
   * deployment without a `settings` service is distinguishable from one whose
   * first frame has simply not arrived yet (see the module comment).
   */
  readonly error?: string
}

/**
 * One path-addressed edit, spelled as the settings remote spells it.
 *
 * The save plan in `model/draft.ts` declares the same union. The two layers must
 * not import each other (the model may not know about transport, and the
 * transport may not know about the page's model), so the wire shape is stated on
 * both sides; `test/client/settings-gateway.test.ts` pins the two declarations
 * together by assigning each to the other, which turns a drifting copy into a
 * compile error instead of a save that quietly sends the wrong op.
 */
export type MutateOp =
  | { readonly op: 'set'; readonly path: readonly string[]; readonly value: unknown }
  | { readonly op: 'unset'; readonly path: readonly string[] }

/** What one save attempt produced. */
export enum SaveOutcomeKind {
  /** The batch landed; the new value is in the snapshot the adapter already holds. */
  Applied = 'applied',
  /** The form moved on since the revision the draft was based on; the adapter re-read it. */
  Conflict = 'conflict',
  /** The provider refused the write (`settings/rejected`): the draft is invalid, not stale. */
  Rejected = 'rejected',
  /** The call itself failed: no answer from the Host, so nothing is known about the write. */
  TransportFailed = 'transport-failed',
}

/** The result of one save attempt, for the page to render. */
export interface SaveOutcome {
  /** Which of the four terminal states the attempt reached. */
  readonly kind: SaveOutcomeKind
  /** Provider-supplied reason, when there is one worth showing. */
  readonly message?: string
}

/** The slice of the settings service the page needs; injectable for tests. */
export interface SettingsGateway {
  /** The current snapshot; the same object the last {@link SettingsGateway.subscribe} notification carried. */
  snapshot(): SettingsSnapshot
  /**
   * Listen for snapshot changes.
   * @param listener - called after every snapshot the adapter publishes.
   * @returns the disposer that stops the subscription.
   */
  subscribe(listener: () => void): () => void
  /**
   * Submit one batch of edits against a revision fence.
   * @param ops - the save plan's ops.
   * @param revision - the revision the draft was based on.
   * @returns the outcome; a conflict or a rejection is an outcome, not a throw.
   */
  save(ops: readonly MutateOp[], revision: number): Promise<SaveOutcome>
  /** Ask the adapter to re-read the form (after a conflict, or a connection reset). */
  reload(): void
}

/** What the page may do with the config form right now. */
export enum SettingsAvailability {
  /** No snapshot yet: render a skeleton, do not render controls. */
  Pending = 'pending',
  /** The value is available and writable. */
  Editable = 'editable',
  /** The value is available but the provider refuses writes: render controls disabled. */
  ReadOnly = 'read-only',
  /** No form for this namespace: say so and render nothing editable. */
  Unavailable = 'unavailable',
}

/**
 * Derive the page-level state of the config card from one snapshot.
 *
 * The error check comes first on purpose: a deployment without a `settings`
 * service reports `loading` forever, so `status` alone cannot tell "not yet"
 * from "never" (see the module comment).
 * @param snapshot - the snapshot the gateway published.
 * @returns what the page may render.
 */
export function settingsAvailability(snapshot: SettingsSnapshot): SettingsAvailability {
  if (snapshot.error !== undefined) return SettingsAvailability.Unavailable
  if (snapshot.status === SettingsStatus.Unavailable) return SettingsAvailability.Unavailable
  if (snapshot.status === SettingsStatus.Loading) return SettingsAvailability.Pending
  return snapshot.writable ? SettingsAvailability.Editable : SettingsAvailability.ReadOnly
}
