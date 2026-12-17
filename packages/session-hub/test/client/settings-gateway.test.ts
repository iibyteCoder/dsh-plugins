/**
 * Contract tests for the settings gateway interface.
 *
 * There is no implementation in this card, so the tests pin down what the next
 * card may rely on:
 *
 * - the availability derivation, including the case that has no answer on the
 *   wire (a deployment without a `settings` service stays `loading` forever and
 *   only reports why through `error`);
 * - that the interface is implementable, by running a fake gateway through a
 *   publish / save / reload cycle;
 * - that the save plan the draft model produces is the same shape the gateway
 *   accepts. The two layers may not import each other, so each states the op
 *   union itself; these assignments make a drifting copy a compile error.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  SaveOpKind,
  diffDraft,
  pathKey,
  type MutateOp as DraftMutateOp,
} from '../../src/client/model/draft.js'
import { FieldControlKind, type FieldDescriptor } from '../../src/client/model/field-model.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  SettingsStatus,
  settingsAvailability,
  type MutateOp as GatewayMutateOp,
  type SaveOutcome,
  type SettingsGateway,
  type SettingsSnapshot,
} from '../../src/client/transport/settings.js'

/** A snapshot whose form has not answered yet. */
const LOADING: SettingsSnapshot = {
  status: SettingsStatus.Loading,
  value: undefined,
  base: undefined,
  user: undefined,
  revision: 0,
  writable: true,
}

/** A snapshot of a served, writable namespace. */
const READY: SettingsSnapshot = {
  ...LOADING,
  status: SettingsStatus.Ready,
  value: { ownership: { record: true } },
  base: { ownership: { record: true } },
  user: {},
  revision: 7,
}

/** One `save` call the fake gateway recorded. */
interface SavedCall {
  /** The ops the caller submitted. */
  readonly ops: readonly GatewayMutateOp[]
  /** The revision fence the caller submitted. */
  readonly revision: number
}

/** A gateway the tests drive directly, with no Host behind it. */
class FakeGateway implements SettingsGateway {
  /** Every `save` call, in order. */
  readonly saved: SavedCall[] = []
  /** How many times the page asked for a re-read. */
  reloads = 0
  private current: SettingsSnapshot
  private readonly listeners = new Set<() => void>()
  private readonly outcome: SaveOutcome

  /**
   * @param initial - the snapshot the gateway starts with.
   * @param outcome - what {@link FakeGateway.save} answers.
   */
  constructor(initial: SettingsSnapshot, outcome: SaveOutcome = { kind: SaveOutcomeKind.Applied }) {
    this.current = initial
    this.outcome = outcome
  }

  /** @returns the published snapshot. */
  snapshot(): SettingsSnapshot {
    return this.current
  }

  /**
   * @param listener - snapshot subscriber.
   * @returns the disposer.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * @param ops - the submitted ops.
   * @param revision - the submitted revision fence.
   * @returns the configured outcome.
   */
  async save(ops: readonly GatewayMutateOp[], revision: number): Promise<SaveOutcome> {
    this.saved.push({ ops, revision })
    return this.outcome
  }

  /** Record a reload request. */
  reload(): void {
    this.reloads += 1
  }

  /**
   * Publish a new snapshot to every subscriber.
   * @param next - the snapshot to publish.
   */
  publish(next: SettingsSnapshot): void {
    this.current = next
    for (const listener of this.listeners) listener()
  }
}

/** The page's save plan producer: the draft model. */
const planToGateway = (ops: readonly DraftMutateOp[]): readonly GatewayMutateOp[] => ops

/** The reverse direction, so a drifting copy on either side is a compile error. */
const gatewayToPlan = (ops: readonly GatewayMutateOp[]): readonly DraftMutateOp[] => ops

/** One editable field, for the save-plan test. */
const FIELDS: readonly FieldDescriptor[] = [{
  path: ['ownership', 'record'],
  key: 'record',
  label: 'Record',
  kind: FieldControlKind.Toggle,
  value: true,
  defaultValue: true,
}]

describe('settings gateway', () => {
  test('a form still loading is pending, not unavailable', () => {
    assert.equal(settingsAvailability(LOADING), SettingsAvailability.Pending)
  })

  test('a loading form that reports an error is unavailable', () => {
    const snapshot: SettingsSnapshot = {
      ...LOADING,
      error: 'settings service is absent: mount @deepseek-ai/dsh-settings with @deepseek-ai/dsh-config-editor',
    }

    assert.equal(settingsAvailability(snapshot), SettingsAvailability.Unavailable)
  })

  test('a served writable namespace is editable', () => {
    assert.equal(settingsAvailability(READY), SettingsAvailability.Editable)
  })

  test('a served namespace that refuses writes is read-only', () => {
    assert.equal(
      settingsAvailability({ ...READY, writable: false }),
      SettingsAvailability.ReadOnly,
    )
  })

  test('a namespace the Host does not serve is unavailable', () => {
    assert.equal(
      settingsAvailability({ ...READY, status: SettingsStatus.Unavailable }),
      SettingsAvailability.Unavailable,
    )
  })

  test('a fake gateway publishes snapshots and records calls', async () => {
    const gateway = new FakeGateway(LOADING)
    const seen: SettingsSnapshot[] = []
    const stop = gateway.subscribe(() => seen.push(gateway.snapshot()))

    gateway.publish(READY)
    assert.deepEqual(seen, [READY])
    assert.deepEqual(gateway.snapshot(), READY)

    const outcome = await gateway.save([{ op: 'unset', path: ['ownership', 'record'] }], READY.revision)
    assert.equal(outcome.kind, SaveOutcomeKind.Applied)
    assert.deepEqual(gateway.saved, [{
      ops: [{ op: 'unset', path: ['ownership', 'record'] }],
      revision: 7,
    }])

    gateway.reload()
    gateway.reload()
    assert.equal(gateway.reloads, 2)

    stop()
    gateway.publish(READY)
    assert.deepEqual(seen, [READY])
  })

  test('the save plan a draft produces is what the gateway accepts', async () => {
    const draft = new Map<string, unknown>([[pathKey(['ownership', 'record']), false]])
    const plan = diffDraft(FIELDS, draft)
    const gateway = new FakeGateway(READY)

    assert.deepEqual(planToGateway(plan.ops), [
      { op: SaveOpKind.Set, path: ['ownership', 'record'], value: false },
    ])
    assert.deepEqual(gatewayToPlan(planToGateway(plan.ops)), plan.ops)
    assert.equal((await gateway.save(planToGateway(plan.ops), READY.revision)).kind, SaveOutcomeKind.Applied)
    assert.deepEqual(gateway.saved.map((call) => call.ops), [plan.ops])
  })

  test('an attempt distinguishes its four outcomes', () => {
    assert.deepEqual(Object.values(SaveOutcomeKind).sort(), [
      'applied',
      'conflict',
      'rejected',
      'transport-failed',
    ])
    const conflict: SaveOutcome = { kind: SaveOutcomeKind.Conflict, message: 'revision 7 is stale' }
    assert.equal(conflict.kind, SaveOutcomeKind.Conflict)
  })
})
