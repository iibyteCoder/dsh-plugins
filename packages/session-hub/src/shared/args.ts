/**
 * Safe readers for decoded tool arguments.
 *
 * Tool arguments arrive as `unknown`; these helpers are the single place that
 * turns them into strings, numbers and records. They never throw on a
 * malformed value, matching the plugin's textual-failure policy.
 *
 * No tool reads its arguments through here any more: every tool declares them
 * with `defineTool` and decodes them once in
 * `tools/tool-definition.ts#coerceArguments`, which is also where the argument
 * tolerance now lives. What stays is used elsewhere: `asToolArgs` and
 * `nonEmptyString` back that decoder and the domain/host narrowing,
 * `nonEmptyString` is the shared "trimmed text or `''`" rule, and
 * `integerOption` / `textOrDash` are the tool-layer clamp and display helpers.
 */
import type { ToolArgs } from './types.js'

/** Narrow a decoded argument value to a plain record. */
export function asToolArgs(value: unknown): ToolArgs {
  return typeof value === 'object' && value !== null ? (value as ToolArgs) : {}
}

/** A trimmed string, or `''` for any non-string/blank value. */
export function nonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Clamp an integer argument into `[min, max]`.
 *
 * Missing, blank and non-finite values fall back to `fallback`; the bounds are
 * applied after truncation so a fractional input stays integral.
 */
export function integerOption(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'number' && !Number.isFinite(value)) return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

/** Stringify a value for display, keeping `null`/`undefined` as `-`. */
export function textOrDash(value: unknown): string {
  return value === undefined || value === null ? '-' : String(value)
}
