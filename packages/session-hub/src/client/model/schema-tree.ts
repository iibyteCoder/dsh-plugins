/**
 * The plugin's config schema as a named tree.
 *
 * The Host never sends a field list. `settings.describe()` carries the schema as
 * a schemastery `{ uid, refs }` envelope, and the client has to rehydrate it
 * (`ctx.settingsSchema.rehydrate(...)`, see
 * `dsh-client-ui-settings/src/client/schema.ts`) before anything can be read off
 * it; the rehydrated node is a *callable* object whose `type`, `meta`, `dict`,
 * `list` and `inner` are own properties. This module is the one place that knows
 * that shape: it turns a rehydrated node into {@link ConfigNode}, so the field
 * model above it works on four kinds instead of schemastery's open-ended node
 * vocabulary.
 *
 * Two properties are load-bearing:
 *
 * - **Totality.** {@link normalizeSchemaNode} never throws. A node it cannot
 *   classify — a `dict`, an `any`, a future `transform`, or a non-node at all —
 *   becomes a {@link ConfigObjectNode} with no children, which contributes no
 *   editable field. Guessing a control for a shape whose validation rules are
 *   unknown would let the page write a value the Host rejects, and a throw on
 *   the render path blanks the whole slot entry; hiding an unknown field is the
 *   recoverable failure, not an edit the schema refuses.
 * - **No meaning invented here.** Defaults, bounds and descriptions are copied
 *   out of `meta`; the closed value set is read from the `const` members of a
 *   `union`. Nothing is re-derived from the plugin's own constants, so the
 *   schema stays the single source of truth for the form.
 *
 * This module also owns {@link humanizeLabel}: a `const` option's label is part
 * of the node, and the field model above reuses the same spelling rule so a
 * value and its control never disagree on how an identifier is written.
 */

/** Discriminator of one schema node. */
export enum ConfigNodeKind {
  Object = 'object',
  Union = 'union',
  Array = 'array',
  Scalar = 'scalar',
}

/** The scalar primitive of a leaf field. */
export enum ConfigScalarKind {
  String = 'string',
  Number = 'number',
  Boolean = 'boolean',
}

/** One node of the rehydrated config schema. */
export type ConfigNode =
  | ConfigObjectNode
  | ConfigUnionNode
  | ConfigArrayNode
  | ConfigScalarNode

/** An object node: a group or a nested section, carrying the schema's key order. */
export interface ConfigObjectNode {
  /** Discriminator. */
  readonly kind: ConfigNodeKind.Object
  /** Child schemas by property name, in declaration order. */
  readonly children: Readonly<Record<string, ConfigNode>>
}

/** One member of a closed value set. */
export interface ConfigEnumOption {
  /** The value a `set` op writes. */
  readonly value: string | number
  /** Human label for the choice; the member's description when it has one. */
  readonly label: string
}

/** A closed value set (`z.union([...])`): what a select control offers. */
export interface ConfigUnionNode {
  /** Discriminator. */
  readonly kind: ConfigNodeKind.Union
  /** At least one option; a union without `const` members normalizes to {@link ConfigObjectNode}. */
  readonly options: readonly ConfigEnumOption[]
}

/** An array node: an editable list of one inner schema. */
export interface ConfigArrayNode {
  /** Discriminator. */
  readonly kind: ConfigNodeKind.Array
  /** Element schema; the field model only renders string lists. */
  readonly inner: ConfigNode
}

/** A leaf value node (`string` / `number` / `boolean`). */
export interface ConfigScalarNode {
  /** Discriminator. */
  readonly kind: ConfigNodeKind.Scalar
  /** Which primitive this leaf holds. */
  readonly scalar: ConfigScalarKind
  /** `meta.default`, or `undefined` when the schema declares none. */
  readonly defaultValue: unknown
  /** `meta.description`, with a locale dictionary resolved to one string. */
  readonly description?: string
  /** `meta.min`, only carried for numbers. */
  readonly min?: number
  /** `meta.max`, only carried for numbers. */
  readonly max?: number
}

/** The `type` discriminators of the schemastery nodes this model classifies. */
enum SchemaType {
  Object = 'object',
  Union = 'union',
  Array = 'array',
  Const = 'const',
  String = 'string',
  Number = 'number',
  Boolean = 'boolean',
}

/** A schema node read as an own-property bag. */
type SchemaBag = Readonly<Record<string, unknown>>

/** What an unclassifiable shape normalizes to: a node with nothing editable. */
const UNSUPPORTED_NODE: ConfigObjectNode = Object.freeze({
  kind: ConfigNodeKind.Object,
  children: Object.freeze({}),
})

/** Where one identifier word ends and the next begins (`allowTitle`, `HTTPCode`). */
const CAMEL_WORD_BOUNDARY = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/

/** Every character an identifier uses between words: snake, kebab, dotted. */
const IDENTIFIER_SEPARATORS = /[^A-Za-z0-9]+/

/**
 * Is this value a schema node we can read properties off?
 *
 * Both shapes occur: a JSON-parsed node is a plain object, while a rehydrated
 * one is a function carrying the same own properties, so an object-only guard
 * would reject exactly the input this module exists to consume.
 * @param value - any candidate.
 * @returns whether property access on the value is meaningful.
 */
function isSchemaBag(value: unknown): value is SchemaBag {
  if (value === null) return false
  return typeof value === 'object' || typeof value === 'function'
}

/**
 * Normalize one rehydrated schema node into the model's node type.
 *
 * @param raw - a node from `ctx.settingsSchema.rehydrate(snapshot.schema)`.
 * @returns the normalized node; an unsupported or malformed shape yields an
 * object node with no children instead of an error.
 */
export function normalizeSchemaNode(raw: unknown): ConfigNode {
  if (!isSchemaBag(raw)) return UNSUPPORTED_NODE
  const type = raw.type
  if (type === SchemaType.Object) return objectNode(raw)
  if (type === SchemaType.Union) return unionNode(raw)
  if (type === SchemaType.Array) return arrayNode(raw)
  if (type === SchemaType.String) return scalarNode(raw, ConfigScalarKind.String)
  if (type === SchemaType.Number) return scalarNode(raw, ConfigScalarKind.Number)
  if (type === SchemaType.Boolean) return scalarNode(raw, ConfigScalarKind.Boolean)
  return UNSUPPORTED_NODE
}

/**
 * Turn one identifier into a label: `allowTitle` → `Allow Title`.
 *
 * The config schema carries no title, so one spelling rule covers both the
 * group/field labels (field model) and the `const` option labels (this module).
 * Splitting on camelCase and on `_`/`-`/`.` keeps the raw identifiers usable as
 * labels without a hand-written label table that would drift from the schema.
 *
 * @param identifier - one path segment or option value.
 * @returns the sentence-cased words, joined by single spaces.
 */
export function humanizeLabel(identifier: string): string {
  const words: string[] = []
  for (const segment of identifier.split(IDENTIFIER_SEPARATORS)) {
    for (const word of segment.split(CAMEL_WORD_BOUNDARY)) {
      if (word.length === 0) continue
      words.push(word.charAt(0).toUpperCase() + word.slice(1))
    }
  }
  return words.join(' ')
}

/**
 * Read one object node's children, in the schema's declaration order.
 * @param bag - the raw object node.
 * @returns the normalized object node.
 */
function objectNode(bag: SchemaBag): ConfigObjectNode {
  const children: Record<string, ConfigNode> = {}
  const dict = bag.dict
  if (isSchemaBag(dict)) {
    for (const [key, child] of Object.entries(dict)) children[key] = normalizeSchemaNode(child)
  }
  return { kind: ConfigNodeKind.Object, children }
}

/**
 * Read a closed value set out of a `union` node's `const` members.
 * @param bag - the raw union node.
 * @returns the union node, or {@link UNSUPPORTED_NODE} when no option can be read.
 */
function unionNode(bag: SchemaBag): ConfigNode {
  const options: ConfigEnumOption[] = []
  const list = bag.list
  if (Array.isArray(list)) {
    for (const member of list) {
      const option = enumOption(member)
      if (option !== undefined) options.push(option)
    }
  }
  return options.length === 0 ? UNSUPPORTED_NODE : { kind: ConfigNodeKind.Union, options }
}

/**
 * Read one union member as a selectable value.
 * @param member - one element of the union's `list`.
 * @returns the option, or `undefined` when the member is not a readable `const`.
 */
function enumOption(member: unknown): ConfigEnumOption | undefined {
  if (!isSchemaBag(member) || member.type !== SchemaType.Const) return undefined
  const value = member.value
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  return { value, label: metaDescription(member) ?? humanizeLabel(String(value)) }
}

/**
 * Read an `array` node and its element schema.
 * @param bag - the raw array node.
 * @returns the normalized array node.
 */
function arrayNode(bag: SchemaBag): ConfigArrayNode {
  return { kind: ConfigNodeKind.Array, inner: normalizeSchemaNode(bag.inner) }
}

/**
 * Read one leaf node's meta.
 * @param bag - the raw leaf node.
 * @param scalar - which primitive the leaf holds.
 * @returns the normalized scalar node.
 */
function scalarNode(bag: SchemaBag, scalar: ConfigScalarKind): ConfigScalarNode {
  const meta = isSchemaBag(bag.meta) ? bag.meta : undefined
  const description = metaDescription(bag)
  const min = scalar === ConfigScalarKind.Number ? finiteNumber(meta?.min) : undefined
  const max = scalar === ConfigScalarKind.Number ? finiteNumber(meta?.max) : undefined
  return {
    kind: ConfigNodeKind.Scalar,
    scalar,
    defaultValue: meta?.default,
    ...(description === undefined ? {} : { description }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  }
}

/**
 * Resolve the description a node's meta carries.
 *
 * schemastery allows a description to be a locale dictionary, in which case the
 * empty key is the default locale and the first string is the best remaining
 * answer; a page that showed the dictionary itself would render JSON at the user.
 * @param bag - the raw node.
 * @returns the description text, or `undefined` when there is none.
 */
function metaDescription(bag: SchemaBag): string | undefined {
  const meta = bag.meta
  if (!isSchemaBag(meta)) return undefined
  const description = meta.description
  if (typeof description === 'string') return description
  if (!isSchemaBag(description)) return undefined
  const fallback = description['']
  if (typeof fallback === 'string') return fallback
  for (const value of Object.values(description)) {
    if (typeof value === 'string') return value
  }
  return undefined
}

/**
 * Narrow a `meta.min` / `meta.max` value.
 * @param value - the raw bound.
 * @returns the bound when it is a finite number, otherwise `undefined`.
 */
function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
