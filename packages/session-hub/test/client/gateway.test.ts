/**
 * Contract tests for the settings gateway: the mapping layer between the Host
 * services and the page.
 *
 * Three things are pinned here, because each one fails silently in a browser:
 *
 * - **the three-state derivation.** A deployment without a `settings` service
 *   leaves the form at `loading` forever; only the mirror says why. A mapping
 *   that trusted `status` alone would show a skeleton that never resolves.
 * - **the failure classification.** `settings/conflict` (the draft is stale)
 *   and `settings/rejected` (the value is wrong) need different copy and
 *   different next actions; a save that collapsed both into "false" would tell
 *   the user the wrong thing.
 * - **the write cycle.** One save is one wire call, its answer is folded back
 *   into the mirror, and a stale fence triggers exactly one forced re-read.
 *
 * The bridge is a fake here; `test/client/host.test.ts` covers the real adapter.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { buildFieldGroups } from '../../src/client/model/field-model.js'
import {
  HostFormStatus,
  createSettingsGateway,
  readSettingsSchema,
  readSettingsSnapshot,
  saveOutcomeOf,
  type HostFormSnapshot,
  type HostMirrorSnapshot,
  type HostNamespaceView,
  type RemoteAnswer,
  type SettingsFormSource,
  type SettingsHostBridge,
  type SettingsMirrorSource,
} from '../../src/client/transport/gateway.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  SettingsStatus,
  settingsAvailability,
  type MutateOp,
} from '../../src/client/transport/settings.js'
import { mockConfigSchema } from './fixture.js'

/** The namespace the fake bridge serves. */
const NAMESPACE = 'tool-test'

/** The form snapshot before any Host view. */
const FORM_LOADING: HostFormSnapshot = {
  status: HostFormStatus.Loading,
  value: undefined,
  base: undefined,
  user: undefined,
  revision: undefined,
  writable: false,
}

/** The mirror snapshot before any describe answer. */
const MIRROR_IDLE: HostMirrorSnapshot = { status: 'idle', view: undefined, error: null }

/**
 * The form snapshot of a served namespace.
 * @param value - the value in effect.
 * @param writable - whether the document accepts writes.
 * @returns the snapshot.
 */
function readyForm(value: unknown, writable = true): HostFormSnapshot {
  return { status: HostFormStatus.Ready, value, base: {}, user: {}, revision: 7, writable }
}

/**
 * A mirror snapshot holding one namespace.
 * @param row - the namespace row.
 * @returns the mirror snapshot.
 */
function mirrorWith(row: HostNamespaceView): HostMirrorSnapshot {
  return { status: 'ready', view: { namespaces: [row], writable: true }, error: null }
}

/** One mutate call the fake bridge recorded. */
interface SavedCall {
  /** The ops that reached the wire. */
  readonly ops: readonly MutateOp[]
  /** The revision fence the ops carried. */
  readonly revision: number
}

/** A bridge the tests drive directly, with no Host behind it. */
class FakeBridge implements SettingsHostBridge {
  readonly namespace: string = NAMESPACE
  /** What the form reports. */
  formSnapshot: HostFormSnapshot = FORM_LOADING
  /** What the mirror holds. */
  mirrorSnapshot: HostMirrorSnapshot = MIRROR_IDLE
  /** Every mutate call, in order. */
  readonly saved: SavedCall[] = []
  /** Every view folded back into the mirror, in order. */
  readonly accepted: unknown[] = []
  /** How many forced re-reads the gateway started. */
  describes = 0
  /** Every revision a whole-section reset carried. */
  readonly resets: number[] = []
  /** The answer `mutate` gives. */
  mutateAnswer: RemoteAnswer = { ok: true, value: { ns: NAMESPACE } }
  /** The answer `describe` gives; its value is this namespace's view. */
  describeAnswer: RemoteAnswer = { ok: true, value: { ns: NAMESPACE } }
  /** Whether `mutate` rejects instead of answering. */
  mutateThrows = false
  /** Whether `describe` rejects instead of answering. */
  describeThrows = false
  /** The whole-section reset, when this bridge offers one. */
  resetSection: ((revision: number) => Promise<RemoteAnswer>) | undefined = undefined

  private readonly formListeners = new Set<() => void>()
  private readonly mirrorListeners = new Set<() => void>()

  readonly form: SettingsFormSource = {
    getSnapshot: (): HostFormSnapshot => this.formSnapshot,
    subscribe: (listener: () => void): (() => void) => {
      this.formListeners.add(listener)
      return (): void => { this.formListeners.delete(listener) }
    },
  }

  readonly mirror: SettingsMirrorSource = {
    getSnapshot: (): HostMirrorSnapshot => this.mirrorSnapshot,
    subscribe: (listener: () => void): (() => void) => {
      this.mirrorListeners.add(listener)
      return (): void => { this.mirrorListeners.delete(listener) }
    },
  }

  /**
   * Take a serialized envelope as it stands: the tests hand this bridge nodes
   * the model already understands, so rehydration has nothing to do.
   * @param serialized - the envelope.
   * @returns the same value.
   */
  rehydrate(serialized: unknown): unknown {
    return serialized
  }

  /**
   * @param ops - the ops the page submitted.
   * @param revision - the revision fence.
   * @returns the configured answer, or rejects when {@link FakeBridge.mutateThrows}.
   */
  async mutate(ops: readonly MutateOp[], revision: number): Promise<RemoteAnswer> {
    this.saved.push({ ops, revision })
    if (this.mutateThrows) throw new Error('socket closed')
    return this.mutateAnswer
  }

  /**
   * @returns the configured answer, or rejects when {@link FakeBridge.describeThrows}.
   */
  async describe(): Promise<RemoteAnswer> {
    this.describes += 1
    if (this.describeThrows) throw new Error('socket closed')
    return this.describeAnswer
  }

  /**
   * @param view - the view the gateway folded in.
   */
  acceptView(view: unknown): void {
    this.accepted.push(view)
  }

  /**
   * Publish a new form snapshot.
   * @param next - the snapshot to publish.
   */
  publishForm(next: HostFormSnapshot): void {
    this.formSnapshot = next
    for (const listener of [...this.formListeners]) listener()
  }

  /**
   * Publish a new mirror snapshot.
   * @param next - the snapshot to publish.
   */
  publishMirror(next: HostMirrorSnapshot): void {
    this.mirrorSnapshot = next
    for (const listener of [...this.mirrorListeners]) listener()
  }

  /**
   * Offer a whole-section reset that records its fence.
   * @param answer - what the reset answers.
   */
  enableReset(answer: RemoteAnswer): void {
    this.resetSection = async (revision: number): Promise<RemoteAnswer> => {
      this.resets.push(revision)
      return answer
    }
  }
}

/** Let the pending microtasks of a fire-and-forget reload run. */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
}

describe('settings snapshot derivation', () => {
  test('a form the Host has not answered for is loading, not unavailable', () => {
    const snapshot = readSettingsSnapshot(NAMESPACE, FORM_LOADING, MIRROR_IDLE)

    assert.equal(snapshot.status, SettingsStatus.Loading)
    assert.equal(snapshot.error, undefined)
    assert.equal(settingsAvailability(snapshot), SettingsAvailability.Pending)
  })

  test('a deployment without a settings service is unavailable with its reason', () => {
    const mirror: HostMirrorSnapshot = { status: 'idle', view: undefined, error: 'settings service is absent' }
    const snapshot = readSettingsSnapshot(NAMESPACE, FORM_LOADING, mirror)

    assert.equal(snapshot.status, SettingsStatus.Unavailable)
    assert.equal(snapshot.error, 'settings service is absent')
    assert.equal(settingsAvailability(snapshot), SettingsAvailability.Unavailable)
  })

  test('a namespace the Host does not serve is unavailable', () => {
    const mirror = mirrorWith({ ns: 'someone-else', schema: {}, revision: 1 })
    const snapshot = readSettingsSnapshot(NAMESPACE, FORM_LOADING, mirror)

    assert.equal(snapshot.status, SettingsStatus.Unavailable)
    assert.notEqual(snapshot.error, undefined)
    assert.equal(settingsAvailability(snapshot), SettingsAvailability.Unavailable)
  })

  test('a served form is ready and carries its revision and writability', () => {
    const snapshot = readSettingsSnapshot(NAMESPACE, readyForm({ ownership: { record: true } }), MIRROR_IDLE)

    assert.equal(snapshot.status, SettingsStatus.Ready)
    assert.equal(snapshot.revision, 7)
    assert.equal(snapshot.writable, true)
    assert.deepEqual(snapshot.value, { ownership: { record: true } })
    assert.equal(settingsAvailability(snapshot), SettingsAvailability.Editable)
  })

  test('a form without a revision yet fences at zero rather than undefined', () => {
    const form: HostFormSnapshot = { ...FORM_LOADING, status: HostFormStatus.Ready, writable: true }
    assert.equal(readSettingsSnapshot(NAMESPACE, form, MIRROR_IDLE).revision, 0)
  })

  test('a served namespace that refuses writes is read-only to the page', () => {
    const snapshot = readSettingsSnapshot(NAMESPACE, readyForm({}, false), MIRROR_IDLE)
    assert.equal(settingsAvailability(snapshot), SettingsAvailability.ReadOnly)
  })

  test('a form the Host reports as unavailable is unavailable, with the mirror reason', () => {
    const form: HostFormSnapshot = { ...readyForm(undefined), status: HostFormStatus.Unavailable }
    const mirror: HostMirrorSnapshot = { status: 'idle', view: undefined, error: 'no provider' }
    const snapshot = readSettingsSnapshot(NAMESPACE, form, mirror)

    assert.equal(snapshot.status, SettingsStatus.Unavailable)
    assert.equal(snapshot.error, 'no provider')
  })
})

describe('schema derivation', () => {
  test('the mirror schema becomes the page field model of 11 groups and 187 leaves', () => {
    const mirror = mirrorWith({ ns: NAMESPACE, schema: mockConfigSchema(), revision: 1 })
    const schema = readSettingsSchema(NAMESPACE, mirror, (serialized) => serialized)

    assert.ok(schema !== undefined, 'the schema should be readable')
    const groups = buildFieldGroups(schema, {}, {})
    assert.equal(groups.length, 11)
    const leaves = groups.reduce((total, group) => total + group.fields.length, 0)
    assert.equal(leaves, 187)
  })

  test('no namespace row yields no schema', () => {
    assert.equal(readSettingsSchema(NAMESPACE, MIRROR_IDLE, (serialized) => serialized), undefined)
  })

  test('an envelope the Host cannot rehydrate yields no schema instead of throwing', () => {
    const mirror = mirrorWith({ ns: NAMESPACE, schema: { uid: 1 }, revision: 1 })
    const schema = readSettingsSchema(NAMESPACE, mirror, () => { throw new Error('not an envelope') })

    assert.equal(schema, undefined)
  })
})

describe('save outcomes', () => {
  test('an accepted write is applied', () => {
    assert.deepEqual(saveOutcomeOf({ ok: true, value: {} }), { kind: SaveOutcomeKind.Applied })
  })

  test('a stale revision is a conflict and keeps the provider reason', () => {
    const outcome = saveOutcomeOf({
      ok: false,
      error: { code: 'settings/conflict', message: 'expected revision 7, found 9' },
    })

    assert.equal(outcome.kind, SaveOutcomeKind.Conflict)
    assert.equal(outcome.message, 'expected revision 7, found 9')
  })

  test('a refused value is a rejection, not a conflict', () => {
    const outcome = saveOutcomeOf({
      ok: false,
      error: { code: 'settings/rejected', message: 'limit must be 1..200' },
    })

    assert.equal(outcome.kind, SaveOutcomeKind.Rejected)
    assert.equal(outcome.message, 'limit must be 1..200')
  })

  test('a failed call is a transport failure, whatever its code', () => {
    for (const code of ['gateway/internal', 'gateway/bad-request', 'gateway/unknown']) {
      assert.equal(saveOutcomeOf({ ok: false, error: { code } }).kind, SaveOutcomeKind.TransportFailed)
    }
  })

  test('a reason is optional', () => {
    assert.deepEqual(
      saveOutcomeOf({ ok: false, error: { code: 'settings/conflict' } }),
      { kind: SaveOutcomeKind.Conflict },
    )
  })
})

describe('settings gateway', () => {
  test('starts from the bridge and notifies on every published snapshot', () => {
    const bridge = new FakeBridge()
    const gateway = createSettingsGateway(bridge)
    const seen: SettingsStatus[] = []
    gateway.subscribe(() => seen.push(gateway.snapshot().status))

    assert.equal(gateway.snapshot().status, SettingsStatus.Loading)

    bridge.publishMirror(mirrorWith({ ns: NAMESPACE, schema: mockConfigSchema(), revision: 1 }))
    bridge.publishForm(readyForm({ ownership: { record: true } }))

    assert.deepEqual(seen, [SettingsStatus.Loading, SettingsStatus.Ready])
    assert.equal(gateway.snapshot().status, SettingsStatus.Ready)
  })

  test('exposes the schema once the mirror answers, and keeps it across form changes', () => {
    const bridge = new FakeBridge()
    const gateway = createSettingsGateway(bridge)
    assert.equal(gateway.schema(), undefined)

    bridge.publishMirror(mirrorWith({ ns: NAMESPACE, schema: mockConfigSchema(), revision: 1 }))
    const schema = gateway.schema()
    assert.notEqual(schema, undefined)

    bridge.publishForm(readyForm({}))
    assert.equal(gateway.schema(), schema)
  })

  test('a save sends one batch and folds the answer view into the mirror', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({ ownership: { record: true } }))
    const gateway = createSettingsGateway(bridge)
    const ops: readonly MutateOp[] = [{ op: 'set', path: ['ownership', 'record'], value: false }]

    const outcome = await gateway.save(ops, 7)

    assert.equal(outcome.kind, SaveOutcomeKind.Applied)
    assert.deepEqual(bridge.saved, [{ ops, revision: 7 }])
    assert.deepEqual(bridge.accepted, [{ ns: NAMESPACE }])
    assert.equal(bridge.describes, 0)
  })

  test('a conflict triggers exactly one forced re-read and folds nothing', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    bridge.mutateAnswer = { ok: false, error: { code: 'settings/conflict' } }
    const gateway = createSettingsGateway(bridge)

    const outcome = await gateway.save([{ op: 'unset', path: ['ownership', 'record'] }], 7)

    assert.equal(outcome.kind, SaveOutcomeKind.Conflict)
    assert.equal(bridge.describes, 1)
    assert.deepEqual(bridge.accepted, [{ ns: NAMESPACE }])
  })

  test('a rejected write does not re-read the Host', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    bridge.mutateAnswer = { ok: false, error: { code: 'settings/rejected', message: 'not volatile' } }
    const gateway = createSettingsGateway(bridge)

    const outcome = await gateway.save([{ op: 'set', path: ['ownership', 'record'], value: true }], 7)

    assert.equal(outcome.kind, SaveOutcomeKind.Rejected)
    assert.equal(outcome.message, 'not volatile')
    assert.equal(bridge.describes, 0)
  })

  test('a write that throws is a transport failure, never an exception', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    bridge.mutateThrows = true
    const gateway = createSettingsGateway(bridge)

    const outcome = await gateway.save([{ op: 'unset', path: ['ownership', 'record'] }], 7)

    assert.equal(outcome.kind, SaveOutcomeKind.TransportFailed)
    assert.equal(outcome.message, 'socket closed')
  })

  test('a reload re-reads the Host and folds its answer', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    const gateway = createSettingsGateway(bridge)

    gateway.reload()
    await flush()

    assert.equal(bridge.describes, 1)
    assert.deepEqual(bridge.accepted, [{ ns: NAMESPACE }])
  })

  test('a failed reload leaves the held snapshot alone', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({ ownership: { record: true } }))
    bridge.describeThrows = true
    const gateway = createSettingsGateway(bridge)
    const before = gateway.snapshot()

    gateway.reload()
    await flush()

    assert.equal(gateway.snapshot(), before)
    assert.deepEqual(bridge.accepted, [])
  })

  test('a whole-section reset is offered only when the Host has replace', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    const gateway = createSettingsGateway(bridge)

    assert.equal(gateway.canReplace(), false)
    assert.equal(await gateway.replaceAll(7), undefined)

    bridge.enableReset({ ok: true, value: { ns: NAMESPACE } })
    assert.equal(gateway.canReplace(), true)
    const outcome = await gateway.replaceAll(11)

    assert.equal(outcome?.kind, SaveOutcomeKind.Applied)
    assert.deepEqual(bridge.resets, [11])
  })

  test('a whole-section reset reports a conflict like any other write', async () => {
    const bridge = new FakeBridge()
    bridge.publishForm(readyForm({}))
    bridge.enableReset({ ok: false, error: { code: 'settings/conflict' } })
    const gateway = createSettingsGateway(bridge)

    const outcome = await gateway.replaceAll(7)

    assert.equal(outcome?.kind, SaveOutcomeKind.Conflict)
    assert.equal(bridge.describes, 1)
  })

  test('a disposed gateway stops notifying and unsubscribes from both sources', () => {
    const bridge = new FakeBridge()
    const gateway = createSettingsGateway(bridge)
    let notified = 0
    gateway.subscribe(() => { notified += 1 })

    bridge.publishForm(readyForm({}))
    assert.equal(notified, 1)

    gateway.dispose()
    bridge.publishForm(readyForm({ ownership: { record: true } }))
    bridge.publishMirror(mirrorWith({ ns: NAMESPACE, schema: mockConfigSchema(), revision: 2 }))

    assert.equal(notified, 1)
  })
})
