/**
 * Contract tests for the context adapter: the one module that knows where the
 * settings services live on a browser plugin's `ctx`.
 *
 * This is the seam most likely to break quietly. A plugin may not import a Host
 * client package, so every service is read structurally — and a renamed method
 * or a moved service would otherwise surface only as a section that says
 * "unavailable" in a browser nobody re-opened. The fakes below are shaped like
 * the real services in the installed host (`ConfigForms.get`,
 * `SettingsDescribeFace`, `remote.settings.mutate/replace/describe`), and each
 * assertion names the call the page actually makes.
 *
 * The namespace identity gets its own check: the settings document is keyed by
 * the profile entry id (`tool-control-hub`), not by the package name, and a
 * mismatch would read some other entry's config.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { CONFIG_NAMESPACE } from '../../src/config/namespace.js'
import {
  HostFormStatus,
  type HostFormSnapshot,
  type HostMirrorSnapshot,
  type HostNamespaceView,
  type RemoteAnswer,
  type SettingsHostBridge,
} from '../../src/client/transport/gateway.js'
import { createHostBridge } from '../../src/client/transport/host.js'

/** The schema envelope the fake mirror holds; the adapter must not read it. */
const SCHEMA_ENVELOPE: unknown = { uid: 1, refs: {} }

/** A form object shaped like `ConfigForm<unknown>`. */
class FakeForm {
  /** What `getSnapshot` answers. */
  snapshot: unknown = {
    status: 'ready',
    value: { ownership: { record: true } },
    base: { ownership: { record: true } },
    user: {},
    revision: 4,
    writable: true,
  }

  private readonly listeners = new Set<() => void>()

  /**
   * @returns the current snapshot.
   */
  getSnapshot(): unknown {
    return this.snapshot
  }

  /**
   * @param listener - snapshot subscriber.
   * @returns the disposer.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return (): void => { this.listeners.delete(listener) }
  }

  /** Notify every subscriber. */
  publish(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/** A describe face shaped like `SettingsDescribeFace`. */
class FakeDescribeFace {
  /** What `getSnapshot` answers. */
  snapshot: unknown = {
    status: 'ready',
    view: {
      writable: true,
      namespaces: [
        { ns: 'someone-else', schema: {}, value: {}, revision: 1 },
        { ns: CONFIG_NAMESPACE, schema: SCHEMA_ENVELOPE, value: {}, revision: 4 },
      ],
    },
    error: null,
  }

  /** Every view folded into the mirror, in order. */
  readonly accepted: unknown[] = []

  private readonly listeners = new Set<() => void>()

  /**
   * @returns the current snapshot.
   */
  getSnapshot(): unknown {
    return this.snapshot
  }

  /**
   * @param listener - snapshot subscriber.
   * @returns the disposer.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return (): void => { this.listeners.delete(listener) }
  }

  /**
   * @param view - the view to fold in.
   */
  acceptView(view: unknown): void {
    this.accepted.push(view)
  }

  /** Notify every subscriber. */
  publish(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/** The wire surface shaped like `remote.settings`. */
class FakeRemoteSettings {
  /** Every call, as method name plus arguments. */
  readonly calls: unknown[][] = []
  /** What `mutate` answers. */
  mutateAnswer: RemoteAnswer = { ok: true, value: { ns: CONFIG_NAMESPACE, revision: 5 } }

  /**
   * @param ns - namespace key.
   * @param ops - the ops.
   * @param revision - the fence.
   * @returns the configured answer.
   */
  async mutate(ns: string, ops: unknown, revision: unknown): Promise<unknown> {
    this.calls.push(['mutate', ns, ops, revision])
    return this.mutateAnswer
  }

  /**
   * @param ns - namespace key.
   * @param section - the replacement section.
   * @param revision - the fence.
   * @returns the configured answer.
   */
  async replace(ns: string, section: unknown, revision: unknown): Promise<unknown> {
    this.calls.push(['replace', ns, section, revision])
    return { ok: true, value: { ns } }
  }

  /**
   * @returns the describe answer.
   */
  async describe(): Promise<unknown> {
    return {
      ok: true,
      value: {
        writable: true,
        hasDocument: true,
        namespaces: [{ ns: CONFIG_NAMESPACE, schema: SCHEMA_ENVELOPE, value: {}, revision: 6 }],
      },
    }
  }
}

/** The schema service shaped like `SettingsSchemaService`. */
class FakeSchemaService {
  /** Every envelope handed to {@link FakeSchemaService.rehydrate}. */
  readonly seen: unknown[] = []

  /**
   * @param serialized - the envelope.
   * @returns a marker node so the test can prove the call crossed.
   */
  rehydrate(serialized: unknown): unknown {
    this.seen.push(serialized)
    return { type: 'string', meta: {} }
  }
}

/** One fake browser context plus the objects behind it. */
interface FakeHost {
  /** The context to hand `createHostBridge`. */
  readonly ctx: unknown
  /** The form service's form. */
  readonly form: FakeForm
  /** The shared describe mirror. */
  readonly mirror: FakeDescribeFace
  /** The wire surface. */
  readonly remote: FakeRemoteSettings
  /** The schema service. */
  readonly schema: FakeSchemaService
}

/**
 * Build a context with every service this page needs.
 * @param options - whether to omit one service, to test the degraded paths.
 * @returns the context and the objects behind it.
 */
function fakeHost(options: { omit?: 'configForms' | 'settingsSchema' | 'remote' } = {}): FakeHost {
  const form = new FakeForm()
  const mirror = new FakeDescribeFace()
  const remote = new FakeRemoteSettings()
  const schema = new FakeSchemaService()
  const configForms = {
    get: (namespace: string): unknown => {
      assert.equal(namespace, CONFIG_NAMESPACE)
      return form
    },
    describe: (): unknown => mirror,
  }
  const ctx: Record<string, unknown> = {
    configForms,
    settingsSchema: schema,
    remote: { settings: remote },
  }
  if (options.omit !== undefined) delete ctx[options.omit]
  return { ctx, form, mirror, remote, schema }
}

/** The form snapshot the gateway reads, narrowing the adapter's answer. */
function readForm(bridge: SettingsHostBridge): HostFormSnapshot {
  return bridge.form.getSnapshot()
}

/** The mirror snapshot the gateway reads, narrowing the adapter's answer. */
function readMirror(bridge: SettingsHostBridge): HostMirrorSnapshot {
  return bridge.mirror.getSnapshot()
}

/**
 * The wire surface of a Host whose `settings` remote has no `replace` endpoint.
 * Built as a plain object because a class method would stay reachable on the
 * prototype even after `delete`.
 * @returns the remote object.
 */
function remoteWithoutReset(): Record<string, unknown> {
  return {
    mutate: async (): Promise<unknown> => ({ ok: true, value: { ns: CONFIG_NAMESPACE } }),
    describe: async (): Promise<unknown> => ({ ok: true, value: { namespaces: [] } }),
  }
}

describe('host bridge', () => {
  test('a context with no settings services yields no bridge', () => {
    const base = fakeHost().ctx as Record<string, unknown>
    assert.equal(createHostBridge(undefined), undefined)
    assert.equal(createHostBridge('ctx'), undefined)
    assert.equal(createHostBridge({}), undefined)
    assert.equal(createHostBridge({ configForms: {} }), undefined)
    assert.equal(createHostBridge({ ...base, remote: {} }), undefined)
  })

  test('each missing service is reported as no bridge, not as a throw', () => {
    assert.equal(createHostBridge(fakeHost({ omit: 'configForms' }).ctx), undefined)
    assert.equal(createHostBridge(fakeHost({ omit: 'remote' }).ctx), undefined)
    assert.equal(createHostBridge(fakeHost({ omit: 'settingsSchema' }).ctx), undefined)
  })

  test('a throwing service getter is reported as no bridge', () => {
    const ctx = {
      get configForms(): unknown {
        throw new Error('service unavailable')
      },
    }
    assert.equal(createHostBridge(ctx), undefined)
  })

  test('the bridge addresses the runtime entry id, not the package name', () => {
    const bridge = createHostBridge(fakeHost().ctx)
    assert.notEqual(bridge, undefined)
    assert.equal(bridge?.namespace, CONFIG_NAMESPACE)
    assert.equal(bridge?.namespace, 'tool-control-hub')
  })

  test('the form face reads status, value, base, user, revision, and writability', () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    const snapshot = readForm(bridge)
    assert.equal(snapshot.status, HostFormStatus.Ready)
    assert.deepEqual(snapshot.value, { ownership: { record: true } })
    assert.deepEqual(snapshot.base, { ownership: { record: true } })
    assert.deepEqual(snapshot.user, {})
    assert.equal(snapshot.revision, 4)
    assert.equal(snapshot.writable, true)
  })

  test('an unknown form status reads as loading rather than as ready', () => {
    const host = fakeHost()
    host.form.snapshot = { status: 'reloading', value: {}, revision: undefined, writable: false }
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    assert.equal(readForm(bridge).status, HostFormStatus.Loading)
    assert.equal(readForm(bridge).revision, undefined)
  })

  test('the form subscription forwards and its disposer really disposes', () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    let notified = 0
    const stop = bridge.form.subscribe(() => { notified += 1 })
    host.form.publish()
    assert.equal(notified, 1)

    stop()
    host.form.publish()
    assert.equal(notified, 1)
  })

  test('the mirror face reads the namespace rows and the refresh failure', () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    const snapshot = readMirror(bridge)
    assert.equal(snapshot.view?.writable, true)
    assert.deepEqual(snapshot.view?.namespaces.map((row: HostNamespaceView) => row.ns), [
      'someone-else',
      CONFIG_NAMESPACE,
    ])
    assert.equal(snapshot.view?.namespaces[1]?.revision, 4)
    assert.equal(snapshot.view?.namespaces[1]?.schema, SCHEMA_ENVELOPE)
    assert.equal(snapshot.error, null)

    host.mirror.snapshot = { status: 'ready', view: undefined, error: 'refresh failed' }
    assert.equal(readMirror(bridge).error, 'refresh failed')
  })

  test('a write forwards the namespace, the ops, and the fence', async () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return
    const ops = [{ op: 'set', path: ['ownership', 'record'], value: false }] as const

    const answer = await bridge.mutate(ops, 4)

    assert.deepEqual(answer, { ok: true, value: { ns: CONFIG_NAMESPACE, revision: 5 } })
    assert.deepEqual(host.remote.calls, [['mutate', CONFIG_NAMESPACE, ops, 4]])
  })

  test('a refused write keeps its wire code and message', async () => {
    const host = fakeHost()
    host.remote.mutateAnswer = { ok: false, error: { code: 'settings/conflict', message: 'revision 9 is newer' } }
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    assert.deepEqual(await bridge.mutate([], 4), {
      ok: false,
      error: { code: 'settings/conflict', message: 'revision 9 is newer' },
    })
  })

  test('a reload reads the Host and answers with this namespace row only', async () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    const answer = await bridge.describe()

    assert.equal(answer.ok, true)
    assert.deepEqual(answer.ok ? answer.value : undefined, {
      ns: CONFIG_NAMESPACE,
      schema: SCHEMA_ENVELOPE,
      revision: 6,
    })
  })

  test('a folded view reaches the shared mirror', () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return
    const view = { ns: CONFIG_NAMESPACE, revision: 7 }

    bridge.acceptView(view)

    assert.deepEqual(host.mirror.accepted, [view])
  })

  test('the schema envelope is handed to the Host rehydrator untouched', () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return

    assert.deepEqual(bridge.rehydrate(SCHEMA_ENVELOPE), { type: 'string', meta: {} })
    assert.deepEqual(host.schema.seen, [SCHEMA_ENVELOPE])
  })

  test('a whole-section reset exists only when the remote has replace', async () => {
    const host = fakeHost()
    const bridge = createHostBridge(host.ctx)
    assert.notEqual(bridge, undefined)
    if (bridge === undefined) return
    assert.notEqual(bridge.resetSection, undefined)

    const answer = await bridge.resetSection?.(4)
    assert.equal(answer?.ok, true)
    assert.deepEqual(host.remote.calls, [['replace', CONFIG_NAMESPACE, {}, 4]])

    const withoutReplace = fakeHost()
    const base = withoutReplace.ctx as Record<string, unknown>
    const degraded = createHostBridge({ ...base, remote: { settings: remoteWithoutReset() } })
    assert.notEqual(degraded, undefined)
    assert.equal(degraded?.resetSection, undefined)
  })

  test('a getter-provided service is read through the context', () => {
    const host = fakeHost()
    const configForms = host.ctx as { configForms: unknown }
    const ctx = {
      get configForms(): unknown {
        return configForms.configForms
      },
      settingsSchema: new FakeSchemaService(),
      remote: { settings: new FakeRemoteSettings() },
    }

    const bridge = createHostBridge(ctx)

    assert.notEqual(bridge, undefined)
    assert.equal(bridge?.namespace, CONFIG_NAMESPACE)
  })
})
