/**
 * Path rules: one normalized spelling, one comparison key, one containment test.
 *
 * A cwd is an identity field here: sessions are grouped, filtered and matched
 * by it, and the host hands the same directory out in several spellings
 * (trailing separators, mixed case, relative vs absolute). Keeping the three
 * rules in one home means a workspace match, a visibility filter and the
 * `workspace` argument cannot disagree about whether two paths name the same
 * directory.
 *
 * Shared-layer on purpose: this is pure `node:path` arithmetic with no host
 * knowledge, so `domain` and `tools` may use it without reaching into `host`.
 */

import path from 'node:path'

/** Absolute path, normalized, without trailing separators (case preserved). */
export function normalizeCwd(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return ''
  return stripTrailingSeparators(path.resolve(value.trim()))
}

/** Case-insensitive comparison key for a path. */
export function cwdKey(value: unknown): string {
  return normalizeCwd(value).toLowerCase()
}

/** True when `candidate` is `root` or lives below it; both are comparison keys. */
export function isWithinPath(candidate: string, root: string): boolean {
  if (candidate === root) return true
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  return candidate.startsWith(prefix)
}

function stripTrailingSeparators(resolved: string): string {
  const root = path.parse(resolved).root
  let value = resolved
  while (value.length > root.length && /[\\/]$/.test(value)) value = value.slice(0, -1)
  return value
}
