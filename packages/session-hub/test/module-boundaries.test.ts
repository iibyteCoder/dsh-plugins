/**
 * The module boundaries the `session-access` split must keep.
 *
 * Layering is a design rule here, not a style preference: `shared` is the
 * bottom layer every other layer may use, `host` adapts the runtime, and
 * `domain`/`tools` build on top. The split of `host/session-access.ts` is only
 * complete if the six single-purpose modules exist, nothing still imports the
 * old god module, and no import points back up the stack — so each of those is
 * stated as a test that reads the sources instead of trusting the review.
 *
 * A cycle is checked too: a split that moves code without removing the knot
 * would pass every other test here and still be the same module in disguise.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const srcRoot = fileURLToPath(new URL('../src/', import.meta.url))

/** One module produced by the split, as a path relative to `src/`. */
const SPLIT_MODULES = [
  'shared/paths.ts',
  'host/session-fields.ts',
  'host/workspace-lookup.ts',
  'host/session-state.ts',
  'host/session-store.ts',
  'host/session-messages.ts',
] as const

/** The layer a module may import, keyed by its own layer. */
const FORBIDDEN_FOR: Readonly<Record<string, readonly string[]>> = {
  shared: ['../host/', '../domain/', '../tools/'],
  host: ['../tools/', '../domain/'],
}

/** Every `.ts` file below `src/<layer>/`, recursively. */
function layerFiles(layer: string): string[] {
  const root = path.join(srcRoot, layer)
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(absolute)
      else if (entry.name.endsWith('.ts')) found.push(absolute)
    }
  }
  walk(root)
  return found
}

/** Module specifiers a file imports, in source order. */
function importSpecifiers(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1] as string)
}

/** Resolve one relative specifier to the `.ts` file it names. */
function resolveImport(from: string, specifier: string): string {
  return path.resolve(path.dirname(from), specifier.replace(/\.js$/, '.ts'))
}

/** Lines in a source file, ignoring the single trailing newline. */
function lineCount(file: string): number {
  const source = readFileSync(file, 'utf8')
  if (source === '') return 0
  return source.replace(/\r?\n$/, '').split(/\r?\n/).length
}

/** The import graph of `src/`, as absolute file → absolute files it imports. */
function sourceGraph(): ReadonlyMap<string, readonly string[]> {
  const graph = new Map<string, string[]>()
  for (const layer of readdirSync(srcRoot, { withFileTypes: true })) {
    if (!layer.isDirectory()) continue
    for (const file of layerFiles(layer.name)) {
      const targets = importSpecifiers(file)
        .filter((specifier) => specifier.startsWith('.'))
        .map((specifier) => resolveImport(file, specifier))
        .filter((target) => existsSync(target))
      graph.set(file, targets)
    }
  }
  return graph
}

/** Every cycle in a graph, each reported as the chain that closes it. */
function findCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const cycles: string[][] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const stack: string[] = []

  const visit = (node: string): void => {
    const status = state.get(node)
    if (status === 'done') return
    if (status === 'visiting') {
      const start = stack.indexOf(node)
      cycles.push([...stack.slice(start), node])
      return
    }

    state.set(node, 'visiting')
    stack.push(node)
    for (const next of graph.get(node) ?? []) visit(next)
    stack.pop()
    state.set(node, 'done')
  }

  for (const node of graph.keys()) visit(node)
  return cycles
}

const shorten = (file: string): string => path.relative(srcRoot, file).replaceAll('\\', '/')

describe('module boundaries', () => {
  for (const [layer, forbidden] of Object.entries(FORBIDDEN_FOR)) {
    test(`${layer} does not import a layer above it`, () => {
      const files = layerFiles(layer)
      assert.ok(files.length > 0, `no sources found under src/${layer}`)

      const violations: string[] = []
      for (const file of files) {
        for (const specifier of importSpecifiers(file)) {
          if (forbidden.some((prefix) => specifier.startsWith(prefix))) {
            violations.push(`${shorten(file)} imports ${specifier}`)
          }
        }
      }
      assert.deepEqual(violations, [])
    })
  }

  test('the source graph is acyclic', () => {
    const cycles = findCycles(sourceGraph())
    assert.deepEqual(cycles.map((cycle) => cycle.map(shorten)), [])
  })

  test('the old god module is gone', () => {
    assert.equal(existsSync(path.join(srcRoot, 'host/session-access.ts')), false)
  })

  test('every split module exists and stays small', () => {
    for (const relative of SPLIT_MODULES) {
      const absolute = path.join(srcRoot, relative)
      assert.ok(statSync(absolute, { throwIfNoEntry: false })?.isFile(), `${relative} is missing`)
      const lines = lineCount(absolute)
      assert.ok(lines <= 200, `${relative} grew to ${lines} lines`)
    }
  })
})
