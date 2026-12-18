/**
 * Reading the plugin's *live* config.
 *
 * The object the host hands to `apply` is not a value snapshot: the four policy
 * nodes are `Volatile` references (see `config/schema.ts`), and when only
 * volatile fields change the loader does not remount the plugin — it commits the
 * new validated snapshot into those same references. A plugin that captured
 * `config.tools` as an object at mount time would therefore keep serving the
 * configuration it started with.
 *
 * So the reading is separated from the resolving: this module only answers "what
 * are the current values?", and the caller decides *when* to ask — `index.ts`
 * builds a reader for the tool layer, and each tool asks once per execution.
 * Nothing here caches, versions or subscribes; the reference is the framework's.
 *
 * The unwrapping is duck-typed on `.get()` instead of importing cosmokit's
 * `isVolatile`, because the built plugin's runtime imports are limited to the
 * host-provided tool and schema packages. A plain value — what a unit test
 * passes — is returned unchanged, which is what lets the test suite drive the
 * real resolver without a host.
 */
import type { ConfigValues } from './schema.js'

/** The four config nodes, as they exist right now. */
export interface ConfigReadings {
  /** Per-tool policy node. */
  readonly tools: unknown
  /** Ownership node. */
  readonly ownership: unknown
  /** New-session permission node. */
  readonly permission: unknown
  /** Allow/deny filter node. */
  readonly filters: unknown
  /**
   * Whether every node came from a live reference.
   *
   * That is the same question as "did the host validate this config?": a live
   * node exists only as the output of the `Config` schema, and the loader
   * resolves a candidate through that schema before committing it. The resolver
   * uses this to skip a validation whose only possible outcome is the value it
   * was given; a plain config has not been validated by anyone, so it is.
   */
  readonly hostValidated: boolean
}

/** The value-bearing node names, in schema order. */
type ConfigNodeName = Exclude<keyof ConfigReadings, 'hostValidated'>

/**
 * A config node that is a live reference rather than a plain value.
 *
 * Structural, not nominal: the host's reference type lives in cosmokit, which
 * the plugin cannot import at run time, and every implementation of it is
 * exactly "something with a snapshot getter".
 */
interface LiveReference {
  /** @returns the current immutable snapshot. */
  get(): unknown
}

/** Every value-bearing node name, spelled once so the reader cannot fall behind. */
const CONFIG_NODE_NAMES: readonly ConfigNodeName[] = ['tools', 'ownership', 'permission', 'filters']

/**
 * Read the current value of every policy node.
 *
 * @param config - The plugin config as `apply` received it: the host's validated
 * `ConfigValues` with live references, a plain object from a test, or anything
 * else at all. A non-object config and a missing node read as `undefined`, which
 * the resolver turns into that node's defaults.
 * @returns One entry per node, holding the value behind its reference.
 */
export function readConfig(config: unknown): ConfigReadings {
  const values: Record<ConfigNodeName, unknown> = {
    tools: undefined,
    ownership: undefined,
    permission: undefined,
    filters: undefined,
  }
  let hostValidated = true
  for (const name of CONFIG_NODE_NAMES) {
    const { value, live } = readNode(config, name)
    values[name] = value
    hostValidated &&= live
  }
  return { ...values, hostValidated }
}

/**
 * Read one node's current value.
 *
 * A live reference is asked for its snapshot every time: that call is the whole
 * point of the type, and caching it here would reintroduce exactly the staleness
 * the volatile config exists to remove.
 */
function readNode(config: unknown, name: ConfigNodeName): ReadNodeResult {
  if (typeof config !== 'object' || config === null) return { value: undefined, live: false }
  const node = (config as Partial<ConfigValues>)[name]
  if (isLiveReference(node)) return { value: node.get(), live: true }
  return { value: node, live: false }
}

/** One node's current value, and whether it came from a live reference. */
interface ReadNodeResult {
  /** The current value of the node. */
  readonly value: unknown
  /** Whether the value was read through a host reference. */
  readonly live: boolean
}

/** Whether a config node is a live reference rather than a plain value. */
function isLiveReference(node: unknown): node is LiveReference {
  return typeof (node as { get?: unknown } | null | undefined)?.get === 'function'
}
