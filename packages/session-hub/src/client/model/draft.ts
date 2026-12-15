/**
 * The page's edit draft and the one write it turns into.
 *
 * The settings service persists one document per namespace behind a revision
 * fence, so a form must not write while the user types: an edit is staged as a
 * draft and submitted once, as a batch of path-addressed ops. This module owns
 * the arithmetic of that batch and nothing else — no React state, no request.
 *
 * ## What an op means
 *
 * - `set` writes the drafted value at the path, creating intermediate objects.
 * - `unset` removes the key, so the value falls back to the layer beneath the
 *   user's overrides (composition base, then schema default). That is why a
 *   field edited *back to its default* produces `unset` rather than a `set` of
 *   the same value: the user's layer then stays empty, the Host keeps ownership
 *   of the default, and a later change to the default is not masked by a stale
 *   explicit value.
 *
 * The Host has no `reset` call and no third op; field resets are `unset` ops and
 * a whole-namespace reset is `replace(ns, {}, revision)`, which is a different
 * call than {@link MutateOp} can express and therefore outside this plan.
 */
import type { FieldDescriptor, FieldGroup } from './field-model.js'

/**
 * Separator of a {@link pathKey}.
 *
 * A NUL byte cannot appear in a config key (they come from schemastery property
 * names and tool names), so joining on it cannot make two paths collide the way
 * a printable separator can: `['a.b']` and `['a', 'b']` stay distinct.
 */
const PATH_KEY_SEPARATOR = '\u0000'

/**
 * The two operations a save plan emits, spelled exactly as the settings remote
 * spells them on the wire.
 */
export const SaveOpKind = {
  /** Write the drafted value at the path. */
  Set: 'set',
  /** Remove the key so the value falls back to its inherited default. */
  Unset: 'unset',
} as const

/** One of the two operation spellings. */
export type SaveOpKind = (typeof SaveOpKind)[keyof typeof SaveOpKind]

/** One path-addressed edit of a save plan. */
export type MutateOp =
  | { readonly op: typeof SaveOpKind.Set; readonly path: readonly string[]; readonly value: unknown }
  | { readonly op: typeof SaveOpKind.Unset; readonly path: readonly string[] }

/** One pending edit: a value staged for one field path. */
export interface DraftChange {
  /** Path from the namespace section root. */
  readonly path: readonly string[]
  /** The staged value. */
  readonly value: unknown
}

/** The mutate payload derived from a draft. */
export interface SavePlan {
  /** Ops for the fields that actually changed, in field order. */
  readonly ops: readonly MutateOp[]
}

/**
 * Key one field path for the draft map.
 * @param path - path from the namespace section root.
 * @returns the composite key.
 */
export function pathKey(path: readonly string[]): string {
  return path.join(PATH_KEY_SEPARATOR)
}

/**
 * Fold a list of staged changes into the map {@link diffDraft} reads.
 * @param changes - the page's staged changes, in any order.
 * @returns the draft keyed by {@link pathKey}; a later change wins.
 */
export function toDraftMap(changes: readonly DraftChange[]): ReadonlyMap<string, unknown> {
  const draft = new Map<string, unknown>()
  for (const change of changes) draft.set(pathKey(change.path), change.value)
  return draft
}

/**
 * Derive the ops that would persist exactly the user's changes.
 *
 * Only fields whose staged value differs from the value in effect produce an op,
 * so saving an untouched form writes nothing; a field staged back to its default
 * produces `unset` instead of restating the default.
 *
 * @param fields - the editable leaves, in page order.
 * @param draft - staged values keyed by {@link pathKey}; absent paths are unchanged.
 * @returns the save plan; its ops follow `fields` order, so a diff of a fixed
 * draft is stable.
 */
export function diffDraft(
  fields: readonly FieldDescriptor[],
  draft: ReadonlyMap<string, unknown>,
): SavePlan {
  const ops: MutateOp[] = []
  for (const field of fields) {
    const key = pathKey(field.path)
    const next = draft.has(key) ? draft.get(key) : field.value
    if (sameValue(next, field.value)) continue
    if (sameValue(next, field.defaultValue)) {
      ops.push({ op: SaveOpKind.Unset, path: field.path })
      continue
    }
    ops.push({ op: SaveOpKind.Set, path: field.path, value: next })
  }
  return { ops }
}

/**
 * Build the plan that resets one group.
 *
 * Every leaf of the group is unspecified rather than set to its default, which
 * is the same reset the per-field control performs, applied to the whole
 * section. Unsetting a field the user never touched is a no-op for the Host.
 * @param group - the group to reset.
 * @returns one `unset` op per leaf, in group order.
 */
export function resetGroupPlan(group: FieldGroup): SavePlan {
  const ops = group.fields.map((field): MutateOp => ({ op: SaveOpKind.Unset, path: field.path }))
  return { ops }
}

/**
 * Compare two config values structurally.
 *
 * A draft stores values, not JSON text: two `['a']` arrays from different edits
 * are the same potential op, and writing one because it is a different object
 * would turn a no-op save into a document change.
 * @param left - one value.
 * @param right - the other value.
 * @returns whether both describe the same config value.
 */
function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((entry, index) => sameValue(entry, right[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left)
    if (keys.length !== Object.keys(right).length) return false
    return keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
  }
  return false
}

/**
 * Narrow a plain JSON object.
 * @param value - any candidate.
 * @returns whether the value is an object (not an array, not `null`).
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
