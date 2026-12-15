/**
 * The bridge from a browser plugin's `ctx` to the settings seam this page uses.
 *
 * `transport/gateway.ts` must not know where the services live: it takes a
 * {@link SettingsHostBridge}. This module is the one place that does know, and
 * it knows it structurally, because a browser half cannot import a Host client
 * package as a module (the client's module table answers only a fixed set of
 * ids, and a bundle that required another plugin's package would fail to load).
 * Every read below is therefore a plain property read off `unknown`, with the
 * shape checked before use.
 *
 * The three services involved, all provided by other plugins in the profile:
 *
 * - `ctx.configForms` (`@deepseek-ai/dsh-client-ui-settings`): `get(namespace)`
 *   answers the form, `describe()` the shared mirror.
 * - `ctx.settingsSchema` (same plugin): `rehydrate(envelope)` turns the
 *   serialized schemastery envelope into a live node.
 * - `ctx.remote.settings` (the gateway): `mutate` / `replace` / `describe`.
 *
 * Absence is reported, never thrown: {@link createHostBridge} answers
 * `undefined` when a service or a method it needs is missing, and the section
 * then renders the unavailable line. A throw here would be caught by the
 * renderer as a crashed slot entry, which is a blanker failure than a message.
 */
import { CONFIG_NAMESPACE } from '../../config/namespace.js'
import {
  HostFormStatus,
  type HostDescribeView,
  type HostFormSnapshot,
  type HostMirrorSnapshot,
  type HostNamespaceView,
  type RemoteAnswer,
  type SchemaRehydrator,
  type SettingsFormSource,
  type SettingsHostBridge,
  type SettingsMirrorSource,
} from './gateway.js'
import type { MutateOp } from './settings.js'

/** Returns nothing; the shape a disposer has. */
const NOOP = (): void => {}

/** Wire code for an answer this adapter could not classify. */
const UNCLASSIFIED_FAILURE = 'gateway/unknown'

/**
 * Read one property off an untrusted value.
 *
 * A cordis `Context` merges services as getters, so `Reflect.get` (not a plain
 * index) is what makes `ctx.configForms` work through this helper.
 * @param value - any candidate.
 * @param key - the property name.
 * @returns the property value, or `undefined` when the candidate cannot have one.
 */
function member(value: unknown, key: string): unknown {
  if (typeof value === 'object' && value !== null) return Reflect.get(value, key)
  if (typeof value === 'function') return Reflect.get(value, key)
  return undefined
}

/**
 * Call one method read off an untrusted value, keeping its receiver.
 * @param target - the object the method belongs to.
 * @param method - the method name.
 * @param args - the arguments to pass.
 * @returns whatever the method answered, or `undefined` when it is not callable.
 */
function invoke(target: unknown, method: string, args: readonly unknown[]): unknown {
  const fn = member(target, method)
  if (typeof fn !== 'function') return undefined
  return Reflect.apply(fn, target, args)
}

/**
 * Narrow one string-valued property.
 * @param value - any candidate.
 * @returns the string, or `undefined`.
 */
function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/**
 * Narrow one number-valued property.
 * @param value - any candidate.
 * @returns the finite number, or `undefined`.
 */
function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Wrap a disposer an untrusted call answered with.
 * @param value - any candidate.
 * @returns a function that disposes, or a no-op when the call answered with nothing callable.
 */
function disposerOf(value: unknown): () => void {
  if (typeof value !== 'function') return NOOP
  return (): void => { Reflect.apply(value, undefined, []) }
}

/**
 * Read one form snapshot.
 * @param raw - the object the form's `getSnapshot` answered with.
 * @returns the snapshot in the shape the gateway reads.
 */
function readFormSnapshot(raw: unknown): HostFormSnapshot {
  const status = text(member(raw, 'status'))
  return {
    status: status === HostFormStatus.Ready
      ? HostFormStatus.Ready
      : status === HostFormStatus.Unavailable ? HostFormStatus.Unavailable : HostFormStatus.Loading,
    value: member(raw, 'value'),
    base: member(raw, 'base'),
    user: member(raw, 'user'),
    revision: number(member(raw, 'revision')),
    writable: member(raw, 'writable') === true,
  }
}

/**
 * Read one namespace row of a describe answer.
 * @param raw - one entry of the answer's `namespaces`.
 * @returns the row, or `undefined` when it names no namespace.
 */
function readNamespaceView(raw: unknown): HostNamespaceView | undefined {
  const ns = text(member(raw, 'ns'))
  if (ns === undefined) return undefined
  return { ns, schema: member(raw, 'schema'), revision: number(member(raw, 'revision')) ?? 0 }
}

/**
 * Read one describe answer.
 * @param raw - the object the mirror's `getSnapshot` held.
 * @returns the view, or `undefined` while no answer is held.
 */
function readDescribeView(raw: unknown): HostDescribeView {
  const rows = member(raw, 'namespaces')
  const namespaces: HostNamespaceView[] = []
  if (Array.isArray(rows)) {
    for (const candidate of rows) {
      const row = readNamespaceView(candidate)
      if (row !== undefined) namespaces.push(row)
    }
  }
  return { namespaces, writable: member(raw, 'writable') === true }
}

/**
 * Read one mirror snapshot.
 * @param raw - the object the describe face's `getSnapshot` answered with.
 * @returns the snapshot in the shape the gateway reads.
 */
function readMirrorSnapshot(raw: unknown): HostMirrorSnapshot {
  const view = member(raw, 'view')
  return {
    status: text(member(raw, 'status')) ?? '',
    view: view === undefined ? undefined : readDescribeView(view),
    error: text(member(raw, 'error')) ?? null,
  }
}

/**
 * Classify one remote answer.
 * @param value - whatever the wire call resolved with.
 * @returns the answer, with an unreadable one reported as a failed call.
 */
function readAnswer(value: unknown): RemoteAnswer {
  if (member(value, 'ok') === true) return { ok: true, value: member(value, 'value') }
  const error = member(value, 'error')
  const code = text(member(error, 'code')) ?? UNCLASSIFIED_FAILURE
  const message = text(member(error, 'message'))
  return { ok: false, error: message === undefined ? { code } : { code, message } }
}

/**
 * Find this plugin's row inside a describe answer.
 * @param value - the answer's value.
 * @param namespace - namespace key.
 * @returns the row, or `undefined` when the Host does not serve it.
 */
function namespaceRow(value: unknown, namespace: string): HostNamespaceView | undefined {
  const rows = member(value, 'namespaces')
  if (!Array.isArray(rows)) return undefined
  for (const candidate of rows) {
    const row = readNamespaceView(candidate)
    if (row !== undefined && row.ns === namespace) return row
  }
  return undefined
}

/**
 * Wrap one form object as the read and subscribe face the gateway takes.
 * @param form - the object `configForms.get(namespace)` answered with.
 * @returns the face, or `undefined` when the object is not a form.
 */
function formSource(form: unknown): SettingsFormSource | undefined {
  if (typeof member(form, 'getSnapshot') !== 'function') return undefined
  if (typeof member(form, 'subscribe') !== 'function') return undefined
  return {
    getSnapshot: () => readFormSnapshot(invoke(form, 'getSnapshot', [])),
    subscribe: (listener) => disposerOf(invoke(form, 'subscribe', [listener])),
  }
}

/**
 * Wrap the shared mirror object as the read and subscribe face the gateway takes.
 * @param face - the object `configForms.describe()` answered with.
 * @returns the face, or `undefined` when the object is not a describe face.
 */
function mirrorSource(face: unknown): SettingsMirrorSource | undefined {
  if (typeof member(face, 'getSnapshot') !== 'function') return undefined
  if (typeof member(face, 'subscribe') !== 'function') return undefined
  return {
    getSnapshot: () => readMirrorSnapshot(invoke(face, 'getSnapshot', [])),
    subscribe: (listener) => disposerOf(invoke(face, 'subscribe', [listener])),
  }
}

/**
 * Read the schema rehydrator off `ctx.settingsSchema`.
 * @param ctx - the browser plugin's context.
 * @returns the rehydrator, or `undefined` when the service is absent.
 */
function schemaRehydrator(ctx: unknown): SchemaRehydrator | undefined {
  const service = member(ctx, 'settingsSchema')
  if (typeof member(service, 'rehydrate') !== 'function') return undefined
  return (serialized): unknown => invoke(service, 'rehydrate', [serialized])
}

/**
 * Assemble the bridge, or report that this deployment cannot serve the page.
 * @param ctx - the browser plugin's context.
 * @returns the bridge, or `undefined` when a service or method is missing.
 */
function buildBridge(ctx: unknown): SettingsHostBridge | undefined {
  const configForms = member(ctx, 'configForms')
  if (configForms === undefined) return undefined
  const form = formSource(invoke(configForms, 'get', [CONFIG_NAMESPACE]))
  const describeFace = invoke(configForms, 'describe', [])
  const mirror = mirrorSource(describeFace)
  const rehydrate = schemaRehydrator(ctx)
  const settings = member(member(ctx, 'remote'), 'settings')
  if (form === undefined || mirror === undefined || rehydrate === undefined) return undefined
  if (typeof member(settings, 'mutate') !== 'function') return undefined
  if (typeof member(settings, 'describe') !== 'function') return undefined

  const reset = member(settings, 'replace')
  const resetSection = typeof reset === 'function'
    ? async (revision: number): Promise<RemoteAnswer> =>
      readAnswer(await invoke(settings, 'replace', [CONFIG_NAMESPACE, {}, revision]))
    : undefined

  return {
    namespace: CONFIG_NAMESPACE,
    form,
    mirror,
    rehydrate,
    mutate: async (ops: readonly MutateOp[], revision: number): Promise<RemoteAnswer> =>
      readAnswer(await invoke(settings, 'mutate', [CONFIG_NAMESPACE, ops, revision])),
    describe: async (): Promise<RemoteAnswer> => {
      const answer = readAnswer(await invoke(settings, 'describe', []))
      return answer.ok ? { ok: true, value: namespaceRow(answer.value, CONFIG_NAMESPACE) } : answer
    },
    acceptView: (view: unknown): void => { invoke(describeFace, 'acceptView', [view]) },
    ...(resetSection === undefined ? {} : { resetSection }),
  }
}

/**
 * Build the settings bridge for one browser plugin context.
 *
 * Returns `undefined` instead of throwing when the deployment composes no
 * settings service, serves no form for this namespace, or answers with an API
 * this adapter does not recognise — the configuration section then renders its
 * unavailable line, which is a state the page is designed to show.
 * @param ctx - the browser plugin's context, or any candidate.
 * @returns the bridge, or `undefined`.
 */
export function createHostBridge(ctx: unknown): SettingsHostBridge | undefined {
  try {
    return buildBridge(ctx)
  } catch {
    return undefined
  }
}
