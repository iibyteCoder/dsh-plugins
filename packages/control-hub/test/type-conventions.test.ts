/**
 * Rule 7 (named types): no anonymous object type in a function signature.
 *
 * A parameter written `options: { readonly readReply?: boolean }` or a return
 * type written `Promise<CreateTarget | { readonly error: string }>` hides a
 * domain concept inside the signature: the shape cannot be named, reused or
 * documented where the concept lives, and every caller has to re-derive it.
 * This test reads the sources and fails on the pattern, so the rule outlives the
 * review that found it instead of relying on the next reviewer noticing.
 *
 * Three guards keep a textual scan from turning brittle:
 *
 * - comments are blanked before matching, so a JSDoc example may spell the bad
 *   shape without tripping the scan;
 * - the raw JSON Schema tables of `tools/*.ts` and the config schema of
 *   `config/schema.ts` are *data*, not types, and are out of scope by
 *   construction: parameter rules only fire inside a signature's parenthesised
 *   parameter region, which those literals never are;
 * - one-line signatures are only matched through the `function`/`const` form,
 *   so a ternary or an object argument cannot look like a return type.
 *
 * Signature positions only: `as { … }` casts describe host payloads outside any
 * signature and are deliberately not covered here.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const srcRoot = fileURLToPath(new URL('../src/', import.meta.url))

/** One rule that recognises an inline object type in a signature position. */
interface SignatureRule {
  /** Short name, reported in the failure message. */
  readonly name: string
  /** Matched against one line of comment-stripped source. */
  readonly pattern: RegExp
  /**
   * Where the rule may fire: `parameter` inside a parameter region, `return` on
   * the line closing the parameter list, `any` anywhere (the pattern carries its
   * own signature anchor).
   */
  readonly scope: 'parameter' | 'return' | 'any'
}

/**
 * Every shape a signature can use to spell an object type inline.
 *
 * The parameter and return rules are anchored on the punctuation that identifies
 * the position (a parameter line, the `):` that closes the list), so object
 * literals elsewhere in a body cannot match them.
 */
const SIGNATURE_RULES: readonly SignatureRule[] = [
  {
    name: 'parameter-type',
    scope: 'parameter',
    pattern: /^[ \t]+(?:readonly[ \t]+)?[A-Za-z_$][\w$]*\??[ \t]*:[ \t]*\{/,
  },
  {
    name: 'parameter-destructured',
    scope: 'parameter',
    pattern: /^[ \t]*(?:\{[^{}]*\}|\})[ \t]*:[ \t]*\{/,
  },
  {
    name: 'return-generic',
    scope: 'return',
    pattern: /^\)[ \t]*:[ \t]*[A-Za-z_$][\w$.]*<[^>]*\{/,
  },
  {
    name: 'return-union',
    scope: 'return',
    pattern: /^\)[ \t]*:[ \t]*[^;{}]*\|[ \t]*\{/,
  },
  {
    name: 'return-direct',
    scope: 'return',
    pattern: /^\)[ \t]*:[ \t]*\{/,
  },
  {
    name: 'type-predicate',
    scope: 'any',
    pattern: /\bis[ \t]+(?:[A-Za-z_$][\w$.]*[ \t]*[&|][ \t]*)*\{/,
  },
  {
    name: 'single-line-parameter',
    scope: 'any',
    pattern:
      /(?:\bfunction[ \t]+[A-Za-z_$][\w$]*|\b(?:const|let)[ \t]+[A-Za-z_$][\w$]*[ \t]*=[ \t]*(?:async[ \t]+)?)\([^()]*[A-Za-z_$][\w$]*\??[ \t]*:[ \t]*\{[^{}]*\}[^()]*\)/,
  },
  {
    name: 'single-line-destructured-parameter',
    scope: 'any',
    pattern: /\([ \t]*\{[^{}]*\}[ \t]*:[ \t]*\{[^{}]*\}[ \t]*\)/,
  },
  {
    name: 'single-line-return',
    scope: 'any',
    pattern:
      /(?:\bfunction[ \t]+[A-Za-z_$][\w$]*[ \t]*\([^()]*\)|\b(?:const|let)[ \t]+[A-Za-z_$][\w$]*[ \t]*=[ \t]*(?:async[ \t]+)?\([^()]*\))[ \t]*:[ \t]*\{/,
  },
]

/**
 * Deliberate exceptions, matched per file and per line.
 *
 * Every entry is a claim that the braces are not a type declaration (or that the
 * type genuinely cannot be named). Keep this list empty unless that claim is
 * true: an entry silently disables the rule for that line.
 */
const ALLOWED_INLINE_SIGNATURES: AllowedInlineSignature[] = []

/** One deliberate exception to {@link SIGNATURE_RULES}. */
interface AllowedInlineSignature {
  /** Path relative to `src/`, with `/` separators. */
  readonly file: string
  /** Matches the flagged line, with indentation trimmed. */
  readonly line: RegExp
  /** Why the match is not a violation. */
  readonly reason: string
}

/** An inline object type found in a signature position. */
interface InlineSignatureType {
  /** 1-based line number. */
  readonly line: number
  /** The trimmed source line. */
  readonly text: string
  /** Names of the rules that matched. */
  readonly rules: readonly string[]
}

/** One source file below `src/`. */
interface SourceFile {
  /** Path relative to `src/`, with `/` separators. */
  readonly path: string
  readonly source: string
}

/** Every `.ts` file below `src/`, recursively, in a stable order. */
function sourceFiles(dir: string = srcRoot): SourceFile[] {
  const found: SourceFile[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...sourceFiles(absolute))
    else if (entry.name.endsWith('.ts')) {
      found.push({
        path: path.relative(srcRoot, absolute).replaceAll('\\', '/'),
        source: readFileSync(absolute, 'utf8'),
      })
    }
  }
  return found
}

/**
 * Blank out comments while keeping every newline.
 *
 * Keeping the newlines lets the caller report lines by index, which is what a
 * readable failure message needs; the blanked text keeps `//` inside a string
 * from starting a comment, because strings are recognised as such.
 */
function stripComments(source: string): string {
  let out = ''
  let state: 'code' | 'line-comment' | 'block-comment' | 'string' | 'template' = 'code'
  let quote = ''
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] as string
    const next = source[index + 1]

    if (state === 'code') {
      if (character === '/' && next === '/') {
        state = 'line-comment'
        index += 1
        continue
      }
      if (character === '/' && next === '*') {
        state = 'block-comment'
        index += 1
        continue
      }
      if (character === '"' || character === "'" || character === '`') {
        state = character === '`' ? 'template' : 'string'
        quote = character
      }
      out += character
      continue
    }

    if (state === 'line-comment') {
      if (character === '\n') {
        out += '\n'
        state = 'code'
      }
      continue
    }

    if (state === 'block-comment') {
      if (character === '*' && next === '/') {
        state = 'code'
        index += 1
        continue
      }
      if (character === '\n') out += '\n'
      continue
    }

    // Inside a literal: copied verbatim except that `//` and `/*` cannot start
    // a comment, and the closing quote returns to code.
    out += character
    if (character === '\\') {
      out += source[index + 1] ?? ''
      index += 1
      continue
    }
    if (state === 'string' && character === quote) {
      state = 'code'
      quote = ''
      continue
    }
    if (state === 'template' && character === quote) {
      state = 'code'
      quote = ''
    }
  }
  return out
}

/** Mark the lines that sit inside a signature's parenthesised parameter list. */
function parameterRegion(lines: readonly string[]): readonly boolean[] {
  const inside = lines.map(() => false)
  let opening = -1
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = (lines[index] as string).trim()
    if (opening < 0) {
      if (trimmed.endsWith('(')) opening = index
      continue
    }
    inside[index] = true
    // The `)` that closes the list either opens a return type or ends the region.
    if (trimmed.startsWith(')') || index - opening > 40) opening = -1
  }
  return inside
}

/** Every inline object type in one file's signature positions. */
function inlineSignatureTypes(source: string): InlineSignatureType[] {
  const lines = stripComments(source).split('\n')
  const insideParameters = parameterRegion(lines)
  const found: InlineSignatureType[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string
    const rules = SIGNATURE_RULES.filter((rule) => {
      if (rule.scope === 'parameter') return (insideParameters[index] as boolean) && rule.pattern.test(line)
      if (rule.scope === 'return') return /^[ \t]*\)/.test(line) && rule.pattern.test(line)
      return rule.pattern.test(line)
    })
    if (rules.length > 0) {
      found.push({ line: index + 1, text: line.trim(), rules: rules.map((rule) => rule.name) })
    }
  }
  return found
}

/** Whether one exception covers this finding. */
function isAllowed(file: SourceFile, found: InlineSignatureType): boolean {
  return ALLOWED_INLINE_SIGNATURES.some(
    (entry) => entry.file === file.path && entry.line.test(found.text),
  )
}

/** Human-readable findings for every file, after the exception list. */
function violationReport(files: readonly SourceFile[]): string[] {
  const report: string[] = []
  for (const file of files) {
    for (const found of inlineSignatureTypes(file.source)) {
      if (isAllowed(file, found)) continue
      report.push(`${file.path}:${found.line}  [${found.rules.join(', ')}]  ${found.text}`)
    }
  }
  return report
}

/**
 * A source fragment that spells every rule's shape.
 *
 * It is the guard on the guard: if a rule is ever narrowed into uselessness, the
 * scan below would pass on an empty result set and stop protecting anything, so
 * each rule must still fire here.
 */
const INLINE_TYPE_SAMPLE = [
  'export async function wait(',
  '  ctx: HostContext,',
  '  options: { readonly readReply?: boolean } = {},',
  '): Promise<WaitResult> {',
  '  return null',
  '}',
  'async function resolve(',
  '  ctx: HostContext,',
  '): Promise<CreateTarget | { readonly error: string }> {',
  '  return null',
  '}',
  'function direct(',
  '  id: string,',
  '): { id: string } {',
  '  return null',
  '}',
  'function isEvent(event: unknown): event is SessionEventView & { type: string } {',
  '  return true',
  '}',
  'function destructured(',
  '  { a }: { a: string },',
  '): string {',
  '  return a',
  '}',
  'function oneLine(a: { b: string }): string {',
  '  return a',
  '}',
  'function oneLineDestructured({ a }: { a: string }): string {',
  '  return a',
  '}',
  'function oneLineReturn(): { a: string } {',
  '  return null',
  '}',
].join('\n')

/** Data and comments that must never be reported. */
const NOT_A_TYPE_SAMPLE = [
  '/**',
  ' * A return type such as `): Promise<{ ok: boolean }>` is not a declaration.',
  ' */',
  'const properties: Record<string, unknown> = {',
  '  workspace: {',
  "    type: 'string',",
  "    description: 'Workspace id, title, or path.',",
  '  },',
  '}',
  'const schema = z.object({',
  '  ownership: { record: z.boolean().default(true) },',
  '})',
  'const request = {',
  '  filters: {',
  '    allowed: [],',
  '  },',
  '}',
  'const picked = flag ? { a: 1 } : { b: 2 }',
  'await applyChanges(',
  '  ctx,',
  '  { title, model, permission },',
  '  { signal: exec.signal },',
  ')',
  'const text = `${count}: {not a type}`',
].join('\n')

describe('type conventions', () => {
  test('every inline signature type shape is detected', () => {
    const found = inlineSignatureTypes(INLINE_TYPE_SAMPLE)
    const rules = new Set(found.flatMap((entry) => entry.rules))

    for (const rule of SIGNATURE_RULES) {
      assert.ok(rules.has(rule.name), `rule "${rule.name}" no longer detects its shape`)
    }
    assert.equal(found.length, 8, `expected 8 flagged lines, got ${found.length}`)
  })

  test('data literals and comments are not reported', () => {
    assert.deepEqual(inlineSignatureTypes(NOT_A_TYPE_SAMPLE), [])
  })

  test('an exception only excuses the line it matches', () => {
    const file: SourceFile = { path: 'tools/sample.ts', source: INLINE_TYPE_SAMPLE }
    const flagged = inlineSignatureTypes(file.source)
    const [first] = flagged
    assert.ok(first !== undefined)

    const allowed: AllowedInlineSignature = {
      file: 'tools/sample.ts',
      line: new RegExp(`^${first.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
      reason: 'synthetic entry used to prove the filter works',
    }
    ALLOWED_INLINE_SIGNATURES.push(allowed)
    try {
      assert.equal(isAllowed(file, first), true)
      const otherFile: SourceFile = { path: 'domain/sample.ts', source: INLINE_TYPE_SAMPLE }
      assert.equal(isAllowed(otherFile, first), false)
    } finally {
      ALLOWED_INLINE_SIGNATURES.pop()
    }
  })

  test('src declares no anonymous signature type', () => {
    const files = sourceFiles()
    assert.ok(files.length > 0, 'no sources found under src/')
    assert.deepEqual(violationReport(files), [])
  })
})
