/**
 * The editable field list of the plugin's config page.
 *
 * Two parallel trees describe the plugin config: the schema tree (structure,
 * defaults, bounds, closed value sets) and the value trees (`value` = what is in
 * effect, `base` = the layer beneath the user's overrides). This module walks
 * both and produces the flat, renderable description the page needs: one
 * {@link FieldDescriptor} per editable leaf, grouped into the collapsible
 * sections of the page.
 *
 * ## Grouping and per-tool field selection
 *
 * The layout is the page's own decision, not a generic schema rule:
 *
 * - `tools` holds one policy object per public tool, so each of its children is
 *   a group of its own (`session_list`, `session_get`, …). A tool reads only
 *   some of the eighteen `ToolPolicy` fields, so each tool group keeps only the
 *   fields listed for it in `tool-fields.ts` ({@link TOOL_POLICY_FIELDS}), in
 *   schema order: 58 tool leaves (47 across the ten session tools and 11
 *   across the nine workspace tools) plus the 7 plugin-wide ones make up the
 *   65 fields the page shows, instead of the 349 a raw flattening yields. A
 *   tool the table does not know falls back to showing all of its schema fields.
 * - each tool group also carries its rail section ({@link ToolSection}): the
 *   ten `session_*` tools form the session section and the nine `workspace_*`
 *   tools the workspace section. The section is looked up in `tool-fields.ts`
 *   ({@link TOOL_SECTION}) and copied onto the group so the rail can split the
 *   list without re-deriving it from tool names.
 * - every other root node (`ownership`, `permission`, `filters`) is a
 *   plugin-wide knob with one to four leaves. They share one group instead of
 *   becoming three near-empty sections next to the nineteen real ones.
 *
 * Hiding a field only hides it: the value stays in the profile. "Reset all"
 * unsets the leaves the page rendered, and a hidden field is one its tool never
 * reads, so leaving its stored value alone cannot change behaviour.
 *
 * ## Copy
 *
 * Group titles/descriptions, field labels/descriptions and select option
 * labels come from `field-copy.ts` (the Chinese copy layer). Anything it has no
 * entry for — an unknown tool, a field added without copy, an option value —
 * falls back to what the model had before: {@link humanizeLabel} for a title or
 * label, the schema's own description, and the schema's option label. So the
 * page stays total when the schema grows ahead of the copy, and the copy table
 * is the only place that knows Chinese.
 *
 * ## Values and defaults
 *
 * A leaf's {@link FieldDescriptor.value} comes from the `value` tree, falling
 * back to `base` and then to the schema default — the same precedence the Host
 * applies when it resolves the config, so a field the Host omitted still shows
 * the value it actually has. `defaultValue` comes from `base`, falling back to
 * the schema default: it is the value an `unset` op would restore, which is what
 * the draft model needs to turn "changed back to default" into a reset.
 *
 * Nothing here reads the DOM, the page, or a service: the function is pure, so
 * the field list is testable without a Host, a React tree, or a mounted slot.
 */
import {
  ConfigNodeKind,
  ConfigScalarKind,
  humanizeLabel,
  type ConfigArrayNode,
  type ConfigEnumOption,
  type ConfigNode,
  type ConfigObjectNode,
  type ConfigScalarNode,
  type ConfigUnionNode,
} from './schema-tree.js'
import { fieldCopyOf, groupCopyOf, optionCopyOf, GLOBAL_GROUP_ID, type FieldCopy } from './field-copy.js'
import {
  TOOLS_SECTION_KEY,
  TOOL_POLICY_FIELDS,
  toolSectionOf,
  type ToolSection,
} from './tool-fields.js'
import type { ToolName } from '../../shared/enums.js'

// The id of the plugin-wide group is defined next to its copy (field-copy.ts) so
// the lookup and the builder cannot disagree on it; re-exported here because
// this module remains the model's public entry point.
export { GLOBAL_GROUP_ID } from './field-copy.js'

/** Which widget renders one field. */
export enum FieldControlKind {
  Toggle = 'toggle',
  Select = 'select',
  Number = 'number',
  Text = 'text',
  StringList = 'string-list',
}

/** One editable leaf of the plugin config. */
export interface FieldDescriptor {
  /** Path from the namespace section root, exactly as a mutate op spells it. */
  readonly path: readonly string[]
  /** The leaf's own key inside its object: the last path segment (`allowTitle`). */
  readonly key: string
  /** Chinese label from the copy layer, or the humanized relative path as a fallback. */
  readonly label: string
  /** Which control renders this leaf. */
  readonly kind: FieldControlKind
  /** The value in effect right now (`value` tree → `base` tree → schema default). */
  readonly value: unknown
  /** The value an `unset` op would restore (`base` tree → schema default). */
  readonly defaultValue: unknown
  /** The closed value set of a `Select` field, with labels from the copy layer where it has them. */
  readonly options?: readonly ConfigEnumOption[]
  /** Chinese description from the copy layer, else the schema's own description. */
  readonly description?: string
  /** Inclusive lower bound of a `Number` field. */
  readonly min?: number
  /** Inclusive upper bound of a `Number` field. */
  readonly max?: number
}

/** One collapsible group of the config page. */
export interface FieldGroup {
  /** Stable group id: the tool name, or {@link GLOBAL_GROUP_ID}. */
  readonly id: string
  /**
   * Which rail section the group belongs to: session tools or workspace tools.
   * Absent for the plugin-wide group (pinned to the rail footer) and for a tool
   * the section table does not know.
   */
  readonly section?: ToolSection
  /** Chinese group title, or a humanized group id when the page has no copy for it. */
  readonly title: string
  /** One sentence saying what the tool does; absent when the page has no copy for the group. */
  readonly description?: string
  /** The group's leaves, in schema declaration order. */
  readonly fields: readonly FieldDescriptor[]
}

/** The value pair one leaf reports. */
interface LeafValues {
  /** The value in effect. */
  readonly value: unknown
  /** The value a reset restores. */
  readonly defaultValue: unknown
}

/** Everything one descriptor needs before its optional parts are decided. */
interface FieldParts {
  /** Path from the namespace section root. */
  readonly path: readonly string[]
  /** Path from the enclosing group, which is what the label spells out. */
  readonly relative: readonly string[]
  /** The leaf's own key (last path segment). */
  readonly key: string
  /** The copy layer's entry for this leaf, when it has one. */
  readonly copy: FieldCopy | undefined
  /** Which control renders the leaf. */
  readonly kind: FieldControlKind
  /** The resolved value pair. */
  readonly values: LeafValues
  /** Select options, when the leaf is a closed value set. */
  readonly options: readonly ConfigEnumOption[] | undefined
  /** Schema description, when the leaf has one. */
  readonly description: string | undefined
  /** Number bound, when the leaf has one. */
  readonly min: number | undefined
  /** Number bound, when the leaf has one. */
  readonly max: number | undefined
}

/** The result of reading one path out of a value tree. */
interface PathRead {
  /** Whether the path exists; a present `undefined` still counts as found. */
  readonly found: boolean
  /** The value at the path, or `undefined` when it is absent. */
  readonly value: unknown
}

/** The answer of a failed path read. */
const PATH_ABSENT: PathRead = { found: false, value: undefined }

/**
 * Build the page's field groups from the schema tree and the two value trees.
 *
 * @param node - the normalized schema of the whole namespace section.
 * @param value - the config value tree in effect.
 * @param base - the config value tree beneath the user's overrides.
 * @returns one group per tool plus {@link GLOBAL_GROUP_ID}; a group with no
 * editable leaf is omitted, and a non-object root yields no groups.
 */
export function buildFieldGroups(
  node: ConfigNode,
  value: unknown,
  base: unknown,
): readonly FieldGroup[] {
  if (node.kind !== ConfigNodeKind.Object) return []

  const groups: FieldGroup[] = []
  const globalFields: FieldDescriptor[] = []
  for (const [key, child] of Object.entries(node.children)) {
    if (key === TOOLS_SECTION_KEY && child.kind === ConfigNodeKind.Object) {
      groups.push(...toolGroups(key, child, value, base))
      continue
    }
    appendFields(globalFields, child, [key], [], value, base)
  }
  if (globalFields.length > 0) {
    groups.push(groupWith(GLOBAL_GROUP_ID, globalFields))
  }
  return groups
}

/**
 * Build one group per policy object under the tool collection.
 * @param collectionKey - the collection's own path segment (`tools`).
 * @param collection - the collection's schema node.
 * @param value - the config value tree in effect.
 * @param base - the config value tree beneath the user's overrides.
 * @returns the tool groups, in schema declaration order.
 */
function toolGroups(
  collectionKey: string,
  collection: ConfigObjectNode,
  value: unknown,
  base: unknown,
): FieldGroup[] {
  const groups: FieldGroup[] = []
  for (const [tool, policy] of Object.entries(collection.children)) {
    const collected: FieldDescriptor[] = []
    appendFields(collected, policy, [collectionKey, tool], [], value, base)
    const fields = fieldsShownFor(tool, collected)
    if (fields.length > 0) groups.push(groupWith(tool, fields))
  }
  return groups
}

/**
 * Assemble one group with its Chinese title and description.
 *
 * A group without copy (an unknown tool) keeps the humanized id as its title
 * and simply has no description — the page never invents a sentence for it.
 * @param id - the group id: a tool name, or {@link GLOBAL_GROUP_ID}.
 * @param fields - the group's leaves, already filtered and in schema order.
 * @returns the group.
 */
function groupWith(id: string, fields: readonly FieldDescriptor[]): FieldGroup {
  const copy = groupCopyOf(id)
  const section = toolSectionOf(id)
  return {
    id,
    ...(section === undefined ? {} : { section }),
    title: copy?.title ?? humanizeLabel(id),
    ...(copy === undefined ? {} : { description: copy.description }),
    fields,
  }
}

/**
 * The fields one tool group shows: the ones the tool actually reads.
 *
 * The list in `tool-fields.ts` is a set, not an ordering: the schema order of
 * `fields` is what the page keeps, so the form follows the Host's declaration
 * order regardless of how the table happens to be written. An unknown tool
 * (no entry in {@link TOOL_POLICY_FIELDS}) is shown in full, so a tool added to
 * the schema before the table is still configurable.
 * @param tool - the tool's schema key.
 * @param fields - every leaf the tool's policy flattened to, in schema order.
 * @returns the leaves the page shows for that tool.
 */
function fieldsShownFor(
  tool: string,
  fields: readonly FieldDescriptor[],
): readonly FieldDescriptor[] {
  if (!Object.hasOwn(TOOL_POLICY_FIELDS, tool)) return fields
  const shown = new Set<string>(TOOL_POLICY_FIELDS[tool as ToolName])
  return fields.filter((field) => shown.has(field.key))
}

/**
 * Append every editable leaf below `node`.
 * @param out - descriptor list to append to.
 * @param node - schema node to walk.
 * @param path - the node's path from the namespace section root.
 * @param relative - the node's path from its group, used for labels.
 * @param value - the config value tree in effect.
 * @param base - the config value tree beneath the user's overrides.
 */
function appendFields(
  out: FieldDescriptor[],
  node: ConfigNode,
  path: readonly string[],
  relative: readonly string[],
  value: unknown,
  base: unknown,
): void {
  if (node.kind === ConfigNodeKind.Object) {
    for (const [key, child] of Object.entries(node.children)) {
      appendFields(out, child, [...path, key], [...relative, key], value, base)
    }
    return
  }
  const field = leafField(node, path, relative, value, base)
  if (field !== undefined) out.push(field)
}

/**
 * Build the descriptor for one leaf, or skip it when no control can render it.
 *
 * An array of anything but strings is skipped on purpose: the settings service
 * addresses array elements by index, so a list editor would have to write
 * element paths, and this page only ever needs `filters`' four string lists.
 * @param node - the leaf schema node.
 * @param path - the leaf's path from the namespace section root.
 * @param relative - the leaf's path from its group.
 * @param value - the config value tree in effect.
 * @param base - the config value tree beneath the user's overrides.
 * @returns the descriptor, or `undefined` when the leaf is not editable here.
 */
function leafField(
  node: ConfigUnionNode | ConfigArrayNode | ConfigScalarNode,
  path: readonly string[],
  relative: readonly string[],
  value: unknown,
  base: unknown,
): FieldDescriptor | undefined {
  const key = leafKey(path)
  const copy = fieldCopyOf(path)
  const tool = policyToolOf(path)
  const values = leafValues(path, value, base, schemaDefaultOf(node))
  const common = { path, relative, key, copy, values }

  if (node.kind === ConfigNodeKind.Union) {
    return fieldDescriptor({
      ...common,
      kind: FieldControlKind.Select,
      options: translatedOptions(key, node.options, tool),
      description: undefined,
      min: undefined,
      max: undefined,
    })
  }
  if (node.kind === ConfigNodeKind.Array) {
    if (!isStringArray(node)) return undefined
    return fieldDescriptor({
      ...common,
      kind: FieldControlKind.StringList,
      options: undefined,
      description: undefined,
      min: undefined,
      max: undefined,
    })
  }
  return fieldDescriptor({
    ...common,
    kind: controlOfScalar(node.scalar),
    options: undefined,
    description: node.description,
    min: node.min,
    max: node.max,
  })
}

/**
 * Assemble one descriptor, keeping absent optional parts absent.
 * @param parts - every part of the descriptor, absent ones spelled `undefined`.
 * @returns the descriptor the page renders.
 */
function fieldDescriptor(parts: FieldParts): FieldDescriptor {
  const description = parts.copy?.description ?? parts.description
  return {
    path: parts.path,
    key: parts.key,
    label: parts.copy?.label ?? parts.relative.map(humanizeLabel).join(' '),
    kind: parts.kind,
    value: parts.values.value,
    defaultValue: parts.values.defaultValue,
    ...(parts.options === undefined ? {} : { options: parts.options }),
    ...(description === undefined ? {} : { description }),
    ...(parts.min === undefined ? {} : { min: parts.min }),
    ...(parts.max === undefined ? {} : { max: parts.max }),
  }
}

/**
 * The leaf's own key: its path's final segment.
 *
 * The page shows it as the code identifier beside the Chinese label, and the
 * per-tool field filter and option copy lookups address it by this key. A
 * leaf's path always has at least one segment (it is a child of some object),
 * so the fallback only satisfies the indexed-access type.
 * @param path - the leaf's path from the namespace section root.
 * @returns the last path segment.
 */
function leafKey(path: readonly string[]): string {
  return path[path.length - 1] ?? ''
}

/**
 * The owning tool of one policy-field path, when the path has the
 * `tools.<tool>.<key>` shape.
 *
 * Option copy is scoped by field key, and a tool-scoped override (workspace
 * `confirm`) additionally needs the tool; a global path (`ownership.record`)
 * has no tool and keeps the shared lookup.
 * @param path - the leaf's path from the namespace section root.
 * @returns the tool key, or `undefined` when the path is not a policy field.
 */
function policyToolOf(path: readonly string[]): string | undefined {
  return path[0] === TOOLS_SECTION_KEY ? path[1] : undefined
}

/**
 * Map a select's schema options to their Chinese labels.
 *
 * The option's value is kept exactly as the schema spelled it — a numeric value
 * set stays numeric on the wire — and only the label is translated. A value
 * without copy keeps the label the schema tree derived for it.
 * @param key - the field's own key, which scopes the option vocabulary.
 * @param options - the union's options, as normalized from the schema.
 * @param tool - the owning tool, so a tool-scoped option override can win.
 * @returns the options with translated labels, in schema order.
 */
function translatedOptions(
  key: string,
  options: readonly ConfigEnumOption[],
  tool: string | undefined,
): readonly ConfigEnumOption[] {
  return options.map((option) => ({
    value: option.value,
    label: optionCopyOf(key, String(option.value), tool) ?? option.label,
  }))
}

/**
 * Resolve one leaf's value and default from the trees the Host sent.
 * @param path - the leaf's path from the namespace section root.
 * @param value - the config value tree in effect.
 * @param base - the config value tree beneath the user's overrides.
 * @param schemaDefault - the schema's own default for this leaf.
 * @returns the value in effect and the value a reset restores.
 */
function leafValues(
  path: readonly string[],
  value: unknown,
  base: unknown,
  schemaDefault: unknown,
): LeafValues {
  const current = readPath(value, path)
  const fallback = readPath(base, path)
  const defaultValue = fallback.found ? fallback.value : schemaDefault
  return { value: current.found ? current.value : defaultValue, defaultValue }
}

/**
 * Read a leaf's schema default.
 *
 * Only scalar nodes carry one: a union's or an array's default is not part of
 * the normalized node, so those leaves take it from the `base` tree, which the
 * Host has already resolved against the schema.
 * @param node - the leaf schema node.
 * @returns the schema default, or `undefined` when the node has none.
 */
function schemaDefaultOf(node: ConfigUnionNode | ConfigArrayNode | ConfigScalarNode): unknown {
  return node.kind === ConfigNodeKind.Scalar ? node.defaultValue : undefined
}

/**
 * Map a scalar primitive to the control that edits it.
 * @param scalar - the leaf's primitive.
 * @returns the control kind.
 */
function controlOfScalar(scalar: ConfigScalarKind): FieldControlKind {
  if (scalar === ConfigScalarKind.Boolean) return FieldControlKind.Toggle
  if (scalar === ConfigScalarKind.Number) return FieldControlKind.Number
  return FieldControlKind.Text
}

/**
 * Whether an array node holds a list this page can edit.
 * @param node - the array node.
 * @returns whether the elements are plain strings.
 */
function isStringArray(node: ConfigArrayNode): boolean {
  const inner = node.inner
  return inner.kind === ConfigNodeKind.Scalar && inner.scalar === ConfigScalarKind.String
}

/**
 * Read one path out of a value tree.
 *
 * The read keeps "absent" apart from "present but `undefined`": a field the Host
 * omitted must fall back to `base`, while a field it set to `null` must not.
 * @param tree - a value tree, or any node of one.
 * @param path - the keys or array indexes to follow.
 * @returns whether the path exists and the value found there.
 */
function readPath(tree: unknown, path: readonly string[]): PathRead {
  let current: unknown = tree
  for (const key of path) {
    if (Array.isArray(current)) {
      const index = Number(key)
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return PATH_ABSENT
      current = current[index]
      continue
    }
    if (!isRecord(current) || !Object.hasOwn(current, key)) return PATH_ABSENT
    current = current[key]
  }
  return { found: true, value: current }
}

/**
 * Narrow a plain JSON object.
 * @param value - any candidate.
 * @returns whether the value is an object (not an array, not `null`).
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
