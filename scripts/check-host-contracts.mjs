#!/usr/bin/env node
/**
 * Host contract drift checker for `packages/control-hub`.
 *
 * `control-hub` never imports the host runtime: it restates the slice of the
 * host surface it calls in `src/host/contracts.ts`, and every test runs against
 * a fake `ctx`. That makes `tsc` and the test suite a self-referential loop —
 * neither can notice that the real DSH host changed a method signature or a
 * projection field name. The 2026-12-01 audit (S31) found five such
 * mismatches by hand, one of which silently returned wrong data
 * (`modelSelection` wire field is `next`, not the internal `pending`).
 *
 * This script turns that hand audit into a repeatable probe:
 *
 *   1. read the installed `app.asar` (the host ships each package's `src/*.ts`
 *      and its `package.json`),
 *   2. pull the `src/**` of the packages the contract mirrors into memory,
 *   3. compare every declared contract method against the real declaration
 *      (existence, call arity, awaitability),
 *   4. compare the hand-written field names against the real wire shapes, and
 *   5. compare the plugin's `devDependencies` against the versions the host
 *      actually ships, so a stale type declaration cannot hide behind `tsc`.
 *
 * Run it after every DSH upgrade and before every plugin release.
 *
 * Usage:
 *   node scripts/check-host-contracts.mjs [--asar <path>] [--dump <dir>] [--json]
 *
 * Exit codes: 0 nothing to fix (all OK, or DRIFT only — a DRIFT still needs a
 * human decision), 1 any BREAKING finding, 2 the host installation could not be
 * read (bad path, corrupt asar, no DSH packages inside).
 *
 * No third-party dependencies: extraction is inlined here on purpose so the
 * probe cannot silently pick up an `asar` package whose offsets disagree.
 */

import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONTRACTS_FILE = join(REPO_ROOT, 'packages', 'control-hub', 'src', 'host', 'contracts.ts')

/** The plugin manifest whose `devDependencies` must match the installed host. */
const PLUGIN_MANIFEST = join(REPO_ROOT, 'packages', 'control-hub', 'package.json')

/** Package roots tried inside the asar, most specific first. */
const PACKAGE_ROOTS = ['dsh/node_modules/@deepseek-ai', 'node_modules/@deepseek-ai']

/** The scope of the host runtime packages; only these are version-aligned. */
const HOST_SCOPE = '@deepseek-ai/'

/**
 * The three verdicts both check families report.
 *
 * `OK` needs no action, `DRIFT` needs a human confirmation, and `BREAKING` has
 * to be fixed before the plugin is built or installed.
 */
const SEVERITY = Object.freeze({ OK: 'OK', DRIFT: 'DRIFT', BREAKING: 'BREAKING' })

/**
 * Host packages whose `src/**` is needed. The service packages are the ones the
 * contract calls directly; `dsh-commands` and `dsh-api-workspace-controller`
 * are here because `Commands.execute` and `WorkspaceController.archiveSession`
 * are only declared there, and `dsh-api-settings-controller` because the model
 * catalog moved onto its `ModelController` service in the 0.3 host.
 */
const HOST_PACKAGES = [
  'dsh-api-session-controller',
  'dsh-session',
  'dsh-session-query',
  'dsh-workspace',
  'dsh-permission-presets',
  'dsh-agent',
  'dsh-commands',
  'dsh-api-workspace-controller',
  'dsh-api-settings-controller',
]

/**
 * One entry per method `contracts.ts` declares, naming where the real
 * declaration lives. `anchor` is a substring of the host signature that must
 * be present for a candidate declaration to count: without it a common name
 * such as `list` or `get` would match an unrelated member of the same package.
 *
 * The expected arity and awaitability are NOT repeated here — they are read
 * from `contracts.ts` itself, so the contract file stays the single source of
 * truth and the two cannot drift apart silently (an entry here without a
 * declaration there, or vice versa, is reported as BREAKING).
 */
const METHOD_CHECKS = [
  { contract: 'SessionController', method: 'list', pkg: 'dsh-api-session-controller', anchor: 'SessionListRequest' },
  { contract: 'SessionController', method: 'create', pkg: 'dsh-api-session-controller', anchor: 'SessionCreateRequest' },
  { contract: 'SessionController', method: 'rename', pkg: 'dsh-api-session-controller', anchor: 'SessionRenameRequest' },
  { contract: 'SessionController', method: 'selectModel', pkg: 'dsh-api-session-controller', anchor: 'SessionSelectModelRequest' },
  { contract: 'SessionController', method: 'resolveAgent', pkg: 'dsh-api-session-controller', anchor: 'ApiSessionAgentResult' },
  { contract: 'SessionAgentResolver', method: 'resolveAgent', pkg: 'dsh-api-session-controller', anchor: 'ApiSessionAgentResult' },
  { contract: 'ModelController', method: 'catalog', pkg: 'dsh-api-settings-controller', anchor: 'ModelCatalog' },
  { contract: 'TargetAgent', method: 'inject', pkg: 'dsh-agent', anchor: 'UserMessage' },
  { contract: 'TargetAgent', method: 'followup', pkg: 'dsh-agent', anchor: 'UserMessage' },
  { contract: 'TargetAgent', method: 'steer', pkg: 'dsh-agent', anchor: 'UserMessage' },
  { contract: 'TargetAgent', method: 'whenIdle', pkg: 'dsh-agent' },
  { contract: 'WorkspaceEntityContract', method: 'attachSession', pkg: 'dsh-workspace', anchor: 'SessionId' },
  { contract: 'WorkspaceEntityContract', method: 'detachSession', pkg: 'dsh-workspace', anchor: 'SessionId' },
  { contract: 'WorkspaceRegistry', method: 'list', pkg: 'dsh-workspace' },
  { contract: 'WorkspaceController', method: 'archiveSession', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceArchiveSessionRequest' },
  { contract: 'WorkspaceController', method: 'unarchiveSession', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceUnarchiveSessionRequest' },
  { contract: 'WorkspaceController', method: 'create', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceCreateRequest' },
  { contract: 'WorkspaceController', method: 'rename', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceRenameRequest' },
  { contract: 'WorkspaceController', method: 'delete', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceDeleteRequest' },
  { contract: 'WorkspaceController', method: 'insertBefore', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceInsertBeforeRequest' },
  { contract: 'WorkspaceController', method: 'insertSessionBefore', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceInsertSessionBeforeRequest' },
  { contract: 'WorkspaceController', method: 'archiveAllSessions', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceArchiveAllSessionsRequest' },
  { contract: 'WorkspaceController', method: 'pinSession', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspacePinSessionRequest' },
  { contract: 'WorkspaceController', method: 'unpinSession', pkg: 'dsh-api-workspace-controller', anchor: 'WorkspaceUnpinSessionRequest' },
  { contract: 'LiveSession', method: 'snapshotEvents', pkg: 'dsh-session', anchor: 'SessionLogOffset' },
  { contract: 'SessionRegistry', method: 'get', pkg: 'dsh-session', anchor: 'SessionId' },
  { contract: 'AgentRegistry', method: 'get', pkg: 'dsh-agent', anchor: 'SessionId' },
  { contract: 'Agents', method: 'get', pkg: 'dsh-agent', anchor: 'SessionId' },
  { contract: 'Commands', method: 'execute', pkg: 'dsh-commands', anchor: 'CommandSubmitAttachment' },
  { contract: 'PermissionPresets', method: 'catalog', pkg: 'dsh-permission-presets', anchor: 'PermissionCatalog' },
  { contract: 'SessionQueryService', method: 'searchSessions', pkg: 'dsh-session-query', anchor: 'SessionSearchRequest' },
  { contract: 'SessionQueryService', method: 'observeSession', pkg: 'dsh-session-query', anchor: 'SessionObservationOptions' },
]

/**
 * Field-level checks for the parts of the host wire that the contract reads by
 * name. These are the cheapest mistakes to make and the hardest to see: a
 * renamed projection field yields `undefined`, renders as `-`, and throws
 * nothing.
 *
 * Each entry is asserted on both sides: `extract` locates the real declaration
 * in the host source, and `contractSide` locates the interface the plugin
 * declares in `contracts.ts`. A host-only assertion would let the contract
 * regress silently, which is exactly how S31 shipped `pending` for a wire field
 * named `next`.
 */
const FIELD_CHECKS = [
  {
    id: 'modelSelection projection wire view',
    contract: 'SessionProjectionValues.modelSelection (SessionModelProjection)',
    pkg: 'dsh-agent',
    file: /model-selection\.ts$/,
    extract: { kind: 'regex', re: /viewSchema:\s*z\.object\(\{[^}]*\}\)/ },
    mustContain: ['lastUsed', 'next'],
    mustNotContain: ['pending'],
    contractSide: { iface: 'SessionModelProjection', mustContain: ['lastUsed', 'next'], mustNotContain: ['pending'] },
    why: 'The wire view of `modelSelection` names the next-request selection `next`; `pending` is only the internal state name. Reading `pending` off a listing row silently yields undefined.',
  },
  {
    id: 'permissions projection wire view',
    contract: 'SessionProjectionValues.permissions (SessionPermissionProjection)',
    pkg: 'dsh-permission-presets',
    file: /src\/types\.ts$/,
    extract: { kind: 'interface', name: 'PermissionSelection' },
    mustContain: ['currentValue'],
    contractSide: { iface: 'SessionPermissionProjection', mustContain: ['currentValue'] },
    why: 'The `permissions` projection folds sandbox mode and approval policy into one preset name; only `currentValue` crosses the wire.',
  },
  {
    id: 'SessionSummary has no workspaceId',
    contract: 'SessionSummary',
    pkg: 'dsh-api-session-controller',
    file: /src\/types\.ts$/,
    extract: { kind: 'interface', name: 'SessionSummary' },
    mustContain: ['sessionId'],
    mustNotContain: ['workspaceId'],
    contractSide: { iface: 'SessionSummary', mustNotContain: ['workspaceId'] },
    why: 'If the host ever exposes a direct session→workspace field, the cwd/sessionIds inference in the plugin can be replaced by it. Until then the contract must not claim it exists.',
  },
  {
    id: 'permissionPresets.catalog() payload',
    contract: 'PermissionCatalogValue (PermissionPresets.catalog)',
    pkg: 'dsh-permission-presets',
    file: /src\/types\.ts$/,
    extract: { kind: 'interface', name: 'PermissionCatalog' },
    mustContain: ['options', 'defaultOptions', 'defaultPreset'],
    contractSide: { iface: 'PermissionCatalogValue', mustContain: ['options', 'defaultPreset'] },
    why: '`catalog()` is synchronous and returns this payload; `options` and `defaultPreset` are what the plugin renders.',
  },
  {
    id: 'Commands result kind value set',
    contract: "CommandResult.kind ('success' | 'error')",
    pkg: 'dsh-commands',
    file: /src\/types\.ts$/,
    extract: { kind: 'typeAlias', name: 'CommandResult' },
    literals: { re: /readonly kind:\s*'([a-z]+)'/g, expect: ['success', 'error'] },
    contractSide: { iface: 'CommandResult', mustContain: ["'success'", "'error'"] },
    why: 'The `/permission` command handler is normalized by the host; a third kind or a renamed one changes how the plugin reports the outcome.',
  },
  {
    id: 'AgentStatus value set',
    contract: 'TargetAgent.status (AgentStatus)',
    pkg: 'dsh-agent',
    file: /src\/runtime-types\.ts$/,
    extract: { kind: 'typeAlias', name: 'AgentStatus' },
    literals: { re: /'([a-z-]+)'/g, expect: ['idle', 'running'] },
    why: "The plugin compares `status === 'running'` to decide steer-vs-followup; a third state or a rename breaks that decision.",
  },
  {
    id: 'workspace registry archivedSessionIds getter',
    contract: 'WorkspaceRegistry.archivedSessionIds',
    pkg: 'dsh-workspace',
    file: /src\/index\.ts$/,
    extract: { kind: 'regex', re: /get archivedSessionIds\(\)[^{]*\{/ },
    mustContain: ['archivedSessionIds'],
    contractSide: { iface: 'WorkspaceRegistry', mustContain: ['archivedSessionIds'] },
    why: 'The plugin reads the archive set from the registry to decide whether a session is closed.',
  },
  {
    id: 'workspace registry pinnedSessionIds getter',
    contract: 'WorkspaceRegistry.pinnedSessionIds',
    pkg: 'dsh-workspace',
    file: /src\/index\.ts$/,
    extract: { kind: 'regex', re: /get pinnedSessionIds\(\)[^{]*\{/ },
    mustContain: ['pinnedSessionIds'],
    contractSide: { iface: 'WorkspaceRegistry', mustContain: ['pinnedSessionIds'] },
    why: 'The plugin reports the pin set from the registry; a renamed or removed getter yields undefined and renders as an empty pin list with no error.',
  },
]

// ---------------------------------------------------------------------------
// small utilities
// ---------------------------------------------------------------------------

/** A failure that means "this tool cannot run", not "the host drifted". */
class ToolError extends Error {}

/** A failure caused by bad command-line usage. */
class UsageError extends Error {}

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function lineOf(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

const isQuote = (ch) => ch === "'" || ch === '"' || ch === '`'

/**
 * Walk TypeScript text, skipping string literals and comments.
 *
 * `visit` receives `(index, char, depth)` for every code character, where
 * `depth` is the nesting depth *surrounding* that character: an opener is
 * reported at the depth it appears in, and a closer at depth -1 when it closes the
 * group the walk started inside. Returning `false` stops the walk at that character.
 */
function walkCode(text, start, visit) {
  let depth = 0
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i)
      if (nl === -1) return
      i = nl - 1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2)
      if (close === -1) return
      i = close + 1
      continue
    }
    if (isQuote(ch)) {
      for (i += 1; i < text.length; i += 1) {
        if (text[i] === '\\') i += 1
        else if (text[i] === ch) break
      }
      continue
    }
    const opens = ch === '(' || ch === '[' || ch === '{'
      || (ch === '<' && /[\w$\s]/.test(text[i - 1] ?? ''))
    const closes = ch === ')' || ch === ']' || ch === '}' || (ch === '>' && text[i - 1] !== '=')
    if (closes) {
      depth -= 1
      if (visit(i, ch, depth) === false) return
    } else if (opens) {
      if (visit(i, ch, depth) === false) return
      depth += 1
    } else if (visit(i, ch, depth) === false) return
  }
}

/** Read the balanced `( … )` that starts at `openIndex`; returns inner text. */
function readParens(text, openIndex) {
  let close = -1
  walkCode(text, openIndex + 1, (index, ch, depth) => {
    if (ch === ')' && depth === -1) {
      close = index
      return false
    }
    return true
  })
  if (close === -1) return undefined
  return { inner: text.slice(openIndex + 1, close), close }
}

/** Read the balanced `{ … }` that starts at `openIndex`; returns inner text. */
function readBraces(text, openIndex) {
  let close = -1
  walkCode(text, openIndex + 1, (index, ch, depth) => {
    if (ch === '}' && depth === -1) {
      close = index
      return false
    }
    return true
  })
  if (close === -1) return undefined
  return { inner: text.slice(openIndex + 1, close), close }
}

/** Read the return type that follows a closing paren, if one is annotated. */
function readReturnType(text, closeIndex) {
  let i = closeIndex + 1
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1
  if (text[i] !== ':') return ''
  i += 1
  const start = i
  let end = text.length
  walkCode(text, i, (index, ch, depth) => {
    if (depth === 0 && (ch === '{' || ch === ';' || ch === '\n')) {
      end = index
      return false
    }
    return true
  })
  return text.slice(start, end).trim()
}

/** Split a parameter list at top-level commas. */
function splitParams(inner) {
  const parts = []
  let start = 0
  walkCode(inner, 0, (index, ch, depth) => {
    if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, index))
      start = index + 1
    }
    return true
  })
  parts.push(inner.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part.length > 0)
}

/** Classify each parameter as required, optional or defaulted. */
function analyzeParams(inner) {
  const params = splitParams(inner)
  let required = 0
  let rest = false
  for (const param of params) {
    if (param.startsWith('...')) {
      rest = true
      continue
    }
    const optional = /^[A-Za-z_$][\w$]*\s*\?/.test(param) || /^[[{][\s\S]*[\]}]\s*\?/.test(param)
    let hasDefault = false
    walkCode(param, 0, (index, ch, depth) => {
      if (depth === 0 && ch === '=' && param[index + 1] !== '>' && param[index - 1] !== '=' && param[index - 1] !== '!') {
        hasDefault = true
        return false
      }
      return true
    })
    if (!optional && !hasDefault) required += 1
  }
  return { count: params.length, required, rest }
}

/**
 * Find every declaration of `method` inside one package's sources.
 *
 * Returns the declaration sites with their parameter classification, whether
 * the declaration is written `async`, and whether it returns a promise.
 */
function findDeclarations(pkg, method) {
  const declRe = new RegExp(
    `(?<![\\w$.])(async\\s+)?${escapeRe(method)}\\??\\s*(?:<[^()<>]*>)?\\s*\\(`,
    'g',
  )
  const found = []
  for (const file of pkg.files) {
    const text = file.text
    declRe.lastIndex = 0
    let match
    while ((match = declRe.exec(text)) !== null) {
      const openIndex = match.index + match[0].length - 1
      const parens = readParens(text, openIndex)
      if (parens === undefined) continue
      const params = analyzeParams(parens.inner)
      const returnType = readReturnType(text, parens.close)
      const asyncKeyword = Boolean(match[1])
      found.push({
        package: pkg.name,
        file: file.path,
        line: lineOf(text, match.index),
        signature: `${method}(${parens.inner.trim().replace(/\s+/g, ' ')})${returnType ? `: ${returnType}` : ''}`,
        signatureText: `${text.slice(match.index, parens.close + 1)}${returnType === '' ? '' : `: ${returnType}`}`,
        params: params.count,
        requiredParams: params.required,
        rest: params.rest,
        asyncKeyword,
        awaitable: asyncKeyword || /Promise\s*</.test(returnType),
        returnType,
      })
    }
  }
  return found
}

/** Locate every interface body declared at the top level of `text`. */
function findInterfaces(text) {
  const out = []
  const re = /export\s+interface\s+([A-Za-z_$][\w$]*)\b[^{]*\{/g
  let match
  while ((match = re.exec(text)) !== null) {
    const openIndex = match.index + match[0].length - 1
    const body = readBraces(text, openIndex)
    if (body === undefined) continue
    out.push({ name: match[1], index: match.index, body: body.inner })
  }
  return out
}

/** Locate a top-level `export type X = …` up to the blank line that ends it. */
function findTypeAlias(text, name) {
  const re = new RegExp(`export\\s+type\\s+${escapeRe(name)}\\b[^=]*=`, 'g')
  const match = re.exec(text)
  if (match === null) return undefined
  const start = match.index
  let end = text.length
  let lastNl = -1
  walkCode(text, match.index + match[0].length, (index, ch, depth) => {
    if (ch === '\n') {
      if (depth === 0 && lastNl !== -1 && /^[ \t]*$/.test(text.slice(lastNl + 1, index))) {
        end = index
        return false
      }
      lastNl = index
    }
    return true
  })
  const body = text.slice(start, end).trim()
  // A pathological slice would only make `mustContain` noisier, so cap it.
  return { name, index: start, body: body.length > 4000 ? '' : body }
}

// ---------------------------------------------------------------------------
// reading the installed host
// ---------------------------------------------------------------------------

/**
 * Open an asar archive and parse its header.
 *
 * The layout is a pickle, and the data offset follows the *header pickle* size
 * (including 4-byte alignment padding), not the JSON length:
 *
 *   [0..4)   uint32 = 4
 *   [4..8)   uint32 = headerSize      (whole header pickle, padding included)
 *   [8..12)  uint32 = inner pickle length (= headerSize - 4)
 *   [12..16) uint32 = jsonLength
 *   [16..16+jsonLength) header JSON
 *   dataOffset = 8 + headerSize
 *
 * Measured on DSH 0.2.2-rc.5: headerSize 5671400, jsonLength 5671389, so the
 * data starts at 5671408; `16 + jsonLength` would be 5671405, three bytes short,
 * which silently shifts every extracted file. Only `headerSize` and the JSON
 * length are load-bearing here, so the exact meaning of [8..12) does not matter.
 */
function openAsar(asarPath) {
  let stats
  try {
    stats = statSync(asarPath)
  } catch (error) {
    throw new ToolError(`cannot read asar: ${asarPath} (${error.code ?? error.message})`)
  }
  if (!stats.isFile()) throw new ToolError(`asar path is not a file: ${asarPath}`)

  const fd = openSync(asarPath, 'r')
  try {
    const head = Buffer.alloc(16)
    if (readSync(fd, head, 0, 16, 0) !== 16) throw new ToolError(`asar header is truncated: ${asarPath}`)
    const headerSize = head.readUInt32LE(4)
    if (headerSize < 8 || headerSize > stats.size) {
      throw new ToolError(`asar header size ${headerSize} is implausible for a ${stats.size}-byte file: ${asarPath}`)
    }
    const headerBuffer = Buffer.alloc(headerSize)
    if (readSync(fd, headerBuffer, 0, headerSize, 8) !== headerSize) {
      throw new ToolError(`asar header is truncated at ${headerSize} bytes: ${asarPath}`)
    }
    const jsonLength = headerBuffer.readUInt32LE(4)
    if (jsonLength <= 0 || jsonLength > headerSize - 8) {
      throw new ToolError(`asar header JSON length ${jsonLength} is out of range: ${asarPath}`)
    }
    let header
    try {
      header = JSON.parse(headerBuffer.subarray(8, 8 + jsonLength).toString('utf8'))
    } catch (error) {
      throw new ToolError(`asar header JSON is not parseable: ${asarPath} (${error.message})`)
    }
    if (header === null || typeof header !== 'object' || typeof header.files !== 'object') {
      throw new ToolError(`asar header has no file tree: ${asarPath}`)
    }
    return { path: asarPath, fd, header, dataOffset: 8 + headerSize, size: stats.size, open: true }
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

function closeAsar(asar) {
  if (asar.open) {
    closeSync(asar.fd)
    asar.open = false
  }
}

/** Follow a list of path segments through the asar file tree. */
function asarNode(asar, segments) {
  let node = asar.header
  for (const segment of segments) {
    const files = node?.files
    if (files === undefined || typeof files !== 'object') return undefined
    node = files[segment]
    if (node === undefined) return undefined
  }
  return node
}

/** Read one regular file out of the asar. */
function asarReadFile(asar, entry, label = 'entry') {
  // The header stores `offset` as a decimal string and `size` as a number; some
  // packers do the opposite, so both are coerced here.
  const size = Number(entry.size)
  const offset = Number(entry.offset)
  if (!Number.isFinite(size) || !Number.isFinite(offset)) {
    throw new ToolError(`asar ${label} has no inline payload (a link or an unpacked file)`)
  }
  const start = asar.dataOffset + offset
  if (start < 0 || start + size > asar.size) throw new ToolError(`asar ${label} points outside the archive`)
  const buffer = Buffer.alloc(size)
  if (readSync(asar.fd, buffer, 0, size, start) !== size) throw new ToolError(`asar ${label} is truncated`)
  return buffer
}

/** Read every `src/**\/*.ts` of one host package into memory. */
function readPackage(asar, name) {
  let root
  let rootSegments
  const tried = []
  for (const prefix of PACKAGE_ROOTS) {
    const segments = [...prefix.split('/'), name]
    const node = asarNode(asar, segments)
    tried.push(segments.join('/'))
    if (node !== undefined) {
      root = node
      rootSegments = segments
      break
    }
  }
  if (root === undefined) return { name, files: [], missing: tried }
  if (root.files?.src === undefined) return { name, files: [], missing: [...tried].map((path) => `${path}/src`) }

  const files = []
  const walk = (node, segments, path) => {
    for (const [childName, child] of Object.entries(node.files ?? {})) {
      const childSegments = [...segments, childName]
      const childPath = `${path}/${childName}`
      if (child.files !== undefined) {
        walk(child, childSegments, childPath)
      } else if (typeof child.link === 'string') {
        // `link` entries are symlinks relative to their own directory; resolve
        // them instead of treating the entry as a payload-bearing file.
        const target = asarNode(asar, [...segments, ...child.link.split('/')])
        if (target?.files !== undefined) walk(target, childSegments, childPath)
        else if (target !== undefined && childPath.endsWith('.ts')) {
          files.push({ path: childPath, text: asarReadFile(asar, target).toString('utf8') })
        }
      } else if (childPath.endsWith('.ts')) {
        files.push({ path: childPath, text: asarReadFile(asar, child, childSegments.join('/')).toString('utf8') })
      }
    }
  }
  walk(root.files.src, [...rootSegments, 'src'], 'src')
  files.sort((left, right) => left.path.localeCompare(right.path))
  return { name, files, missing: files.length === 0 ? [`${name}/src/**/*.ts`] : undefined }
}

/**
 * Read the `version` one host package actually ships in the asar.
 *
 * Takes the name without its scope: `readHostPackageVersion(asar, 'dsh-tools')`
 * reads `dsh/node_modules/@deepseek-ai/dsh-tools/package.json`. A package the
 * host does not ship (or whose manifest cannot be parsed) returns `undefined`
 * instead of failing the run: reporting "the plugin needs a package the
 * runtime does not have" is this check's job, not a tool error.
 */
function readHostPackageVersion(asar, name) {
  for (const prefix of PACKAGE_ROOTS) {
    const directory = [...prefix.split('/'), name]
    const segments = [...directory, 'package.json']
    let node = asarNode(asar, segments)
    if (node === undefined) continue
    // `link` entries are symlinks relative to their own directory.
    if (typeof node.link === 'string') {
      node = asarNode(asar, [...directory, ...node.link.split('/')])
      if (node === undefined) continue
    }
    // A directory in place of a manifest carries no version to read.
    if (node.files !== undefined) continue
    try {
      const parsed = JSON.parse(asarReadFile(asar, node, segments.join('/')).toString('utf8'))
      if (typeof parsed.version === 'string') return parsed.version
    } catch {
      // Unparsable manifest: treated as "not shipped", reported by the caller.
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// contract side
// ---------------------------------------------------------------------------

/** Read the method surface `contracts.ts` declares, one entry per interface. */
function readContractMethods(source) {
  const methods = []
  for (const iface of findInterfaces(source)) {
    const body = iface.body
    const memberRe = /(?:^|\n)[ \t]*(?:readonly\s+)?(async\s+)?([A-Za-z_$][\w$]*)\??\s*(?:<[^()<>]*>)?\s*\(/g
    let match
    while ((match = memberRe.exec(body)) !== null) {
      const openIndex = match.index + match[0].length - 1
      const parens = readParens(body, openIndex)
      if (parens === undefined) continue
      const params = analyzeParams(parens.inner)
      const returnType = readReturnType(body, parens.close)
      methods.push({
        contract: iface.name,
        method: match[2],
        params: params.count,
        awaitable: Boolean(match[1]) || /Promise\s*</.test(returnType),
        returnType,
        line: lineOf(source, iface.index) + lineOf(body, match.index + 1) - 1,
      })
    }
  }
  return methods
}

// ---------------------------------------------------------------------------
// comparisons
// ---------------------------------------------------------------------------

function describeSignature(expected) {
  const params = `${expected.params} param${expected.params === 1 ? '' : 's'}`
  return `${params}, ${expected.awaitable ? 'promise' : 'sync'}`
}

function describeHost(host) {
  const range = host.requiredParams === host.params
    ? `${host.params}`
    : host.rest
      ? `${host.requiredParams}+`
      : `${host.requiredParams}-${host.params}`
  return `${range} param${host.params === 1 ? '' : 's'}, ${host.awaitable ? 'promise' : 'sync'}`
}

function compareMethod(expected, host) {
  if (host === undefined) {
    return { severity: 'BREAKING', message: 'the host does not declare this method' }
  }
  if (expected.params < host.requiredParams) {
    return {
      severity: 'BREAKING',
      message: `the contract passes ${expected.params} argument(s) but the host requires ${host.requiredParams}`,
    }
  }
  if (!host.rest && expected.params > host.params) {
    return {
      severity: 'BREAKING',
      message: `the contract passes ${expected.params} argument(s) but the host accepts at most ${host.params}`,
    }
  }
  if (expected.awaitable !== host.awaitable) {
    return {
      severity: 'DRIFT',
      message: expected.awaitable
        ? 'the contract awaits this call but the host declaration is synchronous'
        : 'the contract treats this call as synchronous but the host declaration returns a promise',
    }
  }
  return { severity: 'OK', message: null }
}

/** Locate the snippet a field check names, inside the package's sources. */
function locateFieldSnippet(check, pkg) {
  const scoped = pkg.files.filter((file) => check.file.test(file.path))
  if (scoped.length === 0) {
    return { error: `no source file matching ${check.file} in @deepseek-ai/${check.pkg}` }
  }
  for (const file of scoped) {
    const text = file.text
    if (check.extract.kind === 'interface') {
      const hit = findInterfaces(text).find((iface) => iface.name === check.extract.name)
      if (hit !== undefined) return { file: file.path, line: lineOf(text, hit.index), text: hit.body }
    } else if (check.extract.kind === 'typeAlias') {
      const hit = findTypeAlias(text, check.extract.name)
      if (hit !== undefined) return { file: file.path, line: lineOf(text, hit.index), text: hit.body }
    } else {
      const hit = check.extract.re.exec(text)
      if (hit !== null) return { file: file.path, line: lineOf(text, hit.index), text: hit[0] }
    }
  }
  return { error: `declaration not found in @deepseek-ai/${check.pkg} (${check.extract.kind === 'regex' ? 'pattern' : check.extract.name})` }
}

/** Shared `mustContain` / `mustNotContain` evaluation for one snippet. */
function needleProblems(text, mustContain, mustNotContain) {
  const problems = []
  for (const needle of mustContain ?? []) {
    if (!text.includes(needle)) problems.push(`\`${needle}\` is gone`)
  }
  for (const needle of mustNotContain ?? []) {
    if (text.includes(needle)) problems.push(`\`${needle}\` now exists`)
  }
  return problems
}

/**
 * Check one wire-field claim on both sides.
 *
 * The host side is the real declaration inside the asar; the contract side is
 * the interface the plugin declares in `contracts.ts`. Checking only the host
 * would let the contract regress quietly (the S31 `pending` bug was exactly a
 * wrong name on the contract side), so both are asserted.
 */
function compareField(check, pkg, contractSource) {
  const located = locateFieldSnippet(check, pkg)
  const problems = []
  let site = null
  if (located.error !== undefined) {
    problems.push(`host: ${located.error}`)
  } else {
    site = located
    for (const problem of needleProblems(located.text, check.mustContain, check.mustNotContain)) {
      problems.push(`host: ${problem}`)
    }
    if (check.literals !== undefined) {
      const actual = [...located.text.matchAll(check.literals.re)].map((match) => match[1])
      const unique = [...new Set(actual)].sort()
      const wanted = [...new Set(check.literals.expect)].sort()
      if (unique.join(',') !== wanted.join(',')) {
        problems.push(`host: value set is [${unique.join(', ')}], expected [${wanted.join(', ')}]`)
      }
    }
  }

  let contractSite = null
  if (check.contractSide !== undefined) {
    const iface = findInterfaces(contractSource).find((candidate) => candidate.name === check.contractSide.iface)
    if (iface === undefined) {
      problems.push(`contract: contracts.ts declares no interface ${check.contractSide.iface}`)
    } else {
      contractSite = { line: lineOf(contractSource, iface.index) }
      for (const problem of needleProblems(iface.body, check.contractSide.mustContain, check.contractSide.mustNotContain)) {
        problems.push(`contract: ${check.contractSide.iface} ${problem}`)
      }
    }
  }

  return {
    severity: problems.length === 0 ? 'OK' : 'DRIFT',
    message: problems.length === 0 ? null : problems.join('; '),
    site,
    contractSite,
  }
}

// ---------------------------------------------------------------------------
// dependency alignment
// ---------------------------------------------------------------------------

/**
 * Parse `major.minor.patch` with an optional `-prerelease` tail.
 *
 * Build metadata (`+…`) never changes the API line, so it is ignored. Anything
 * that is not a concrete version returns `undefined`, which the caller reports
 * as "cannot compare, confirm by hand" rather than as a hard failure.
 */
function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(text.trim())
  if (match === null) return undefined
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? '',
  }
}

/**
 * The bare version a `devDependencies` spec names, without its range prefix.
 *
 * `~4.2.0`, `^4.2.0` and `4.2.0` all name `4.2.0`: the comparison is against
 * the version the host installs, not against pnpm's resolution rules, so the
 * prefix carries no information here. A range that names no single version
 * (`*`, `latest`, `>=0.3.0`, `a || b`) keeps its text and fails to parse.
 */
function rangeBase(spec) {
  return spec.replace(/^\s*[\^~=v]+/, '').trim()
}

/**
 * How much a `devDependencies` version difference matters.
 *
 * `pnpm check` resolves types from `devDependencies` only, while the plugin
 * *runs* against whatever the installed host ships, so the two can drift
 * without a single compile error — this check is the only thing that sees both
 * numbers at once. Three grades, and the split between the last two is the
 * whole point:
 *
 * - `OK`: the declared version equals the host version, so `tsc` and the
 *   runtime read the same declarations.
 * - `DRIFT`: same `major.minor`, different `patch` or prerelease
 *   (`0.3.0-rc.1` vs `0.3.0-rc.2`). Inside one minor the host keeps the names
 *   and call shapes this plugin restates — a fix release or a newer `rc` adds
 *   no API the declared types are missing — but behaviour and wire details may
 *   have moved, so the new version has to be re-confirmed against it
 *   (`pnpm check`, `pnpm check:contracts`). It does not block a build.
 * - `BREAKING`: a different `major` or `minor`. The host makes no
 *   compatibility promise across a minor boundary — 0.3 moved the model
 *   catalog from `sessionController.modelCatalog()` to
 *   `modelController.catalog()` — so the declared types can describe an API the
 *   runtime no longer has, and `tsc` cannot see it. Building or installing the
 *   plugin against those stale declarations ships the mismatch, so this must be
 *   fixed before anything else.
 *
 * @param spec - the raw spec as written in the manifest, range prefix included.
 * @param hostVersion - the raw `version` the installed host ships, or
 *   `undefined` when the host does not ship the package.
 * @returns the severity, the rule that fired (for the table) and the full
 *   explanation (for the findings list).
 */
function classifyVersionAlignment(spec, hostVersion) {
  if (hostVersion === undefined) {
    return {
      severity: SEVERITY.BREAKING,
      reason: 'the host does not ship it',
      message: 'the installed host does not ship this package, so the plugin compiles against declarations whose runtime cannot be resolved',
    }
  }
  const declaredText = rangeBase(spec)
  const host = parseVersion(hostVersion)
  if (host === undefined) {
    return {
      severity: SEVERITY.DRIFT,
      reason: 'host version unparsable',
      message: `the host ships \`${hostVersion}\`, which is not a concrete version; compare it by hand`,
    }
  }
  const declared = parseVersion(declaredText)
  if (declared === undefined) {
    return {
      severity: SEVERITY.DRIFT,
      reason: 'declared range is not concrete',
      message: `\`${spec}\` names no concrete version; pin \`${hostVersion}\` so the types and the runtime cannot disagree`,
    }
  }
  if (declared.major !== host.major || declared.minor !== host.minor) {
    return {
      severity: SEVERITY.BREAKING,
      reason: 'major/minor differ',
      message: `declared ${declaredText} vs host ${hostVersion}: major/minor differ, so the declared types describe a different API line than the running host — bump devDependencies first`,
    }
  }
  if (declared.patch !== host.patch || declared.prerelease !== host.prerelease) {
    return {
      severity: SEVERITY.DRIFT,
      reason: 'patch/prerelease differ',
      message: `declared ${declaredText} vs host ${hostVersion}: same ${host.major}.${host.minor} but a different patch/prerelease, so the declarations and the runtime are out of step — sync devDependencies to the host version and re-confirm`,
    }
  }
  return { severity: SEVERITY.OK, reason: '', message: null }
}

/**
 * Check every `@deepseek-ai/*` entry of the plugin manifest's `devDependencies`
 * against the version the installed host ships.
 *
 * The reverse direction is deliberately not a finding: the host ships hundreds
 * of `@deepseek-ai/*` packages and the plugin is allowed to use a small subset,
 * so a package the manifest does not declare is simply unused. A package the
 * manifest declares but the host does not ship is the dangerous direction and
 * is reported as `BREAKING` by {@link classifyVersionAlignment}.
 */
function checkDependencyAlignment(asar) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(PLUGIN_MANIFEST, 'utf8'))
  } catch (error) {
    throw new ToolError(`cannot read ${PLUGIN_MANIFEST}: ${error.code ?? error.message}`)
  }
  const declared = manifest?.devDependencies
  if (declared === null || typeof declared !== 'object' || Array.isArray(declared)) {
    throw new ToolError(`${PLUGIN_MANIFEST} declares no devDependencies object to align`)
  }

  const checks = Object.keys(declared)
    .filter((name) => name.startsWith(HOST_SCOPE))
    .sort()
    .map((name) => {
      const spec = declared[name]
      const hostVersion = readHostPackageVersion(asar, name.slice(HOST_SCOPE.length))
      const verdict = typeof spec === 'string'
        ? classifyVersionAlignment(spec, hostVersion)
        : {
            severity: SEVERITY.DRIFT,
            reason: 'no version string',
            message: `\`${name}\` does not declare a version string; pin the version the host ships`,
          }
      return {
        family: 'dependency',
        name,
        declared: typeof spec === 'string' ? spec : String(spec),
        host: hostVersion ?? null,
        severity: verdict.severity,
        reason: verdict.reason,
        message: verdict.message,
      }
    })
  return { manifest: PLUGIN_MANIFEST, checks, summary: summarize(checks) }
}

// ---------------------------------------------------------------------------
// reporting
// ---------------------------------------------------------------------------

/** Human-readable label of each severity; derived from {@link SEVERITY}. */
const RESULT_LABEL = {
  [SEVERITY.OK]: 'OK',
  [SEVERITY.DRIFT]: 'DRIFT',
  [SEVERITY.BREAKING]: 'BREAKING',
}

/** Count one check family's severities; each family is summarized on its own. */
function summarize(checks) {
  return {
    total: checks.length,
    ok: checks.filter((check) => check.severity === SEVERITY.OK).length,
    drift: checks.filter((check) => check.severity === SEVERITY.DRIFT).length,
    breaking: checks.filter((check) => check.severity === SEVERITY.BREAKING).length,
  }
}

/** A declaration under `client/` mirrors the API for a remote caller; prefer the service one. */
const CLIENT_VIEW = /(^|\/)client\//

function pad(text, width) {
  return text.length >= width ? text : text + ' '.repeat(width - text.length)
}

/** `@deepseek-ai/dsh-agent/src/index.ts:580` as `agent/src/index.ts:580`. */
function siteLabel(site) {
  if (site === null) return '—'
  return `${site.package.replace(/^dsh-/, '')}/${site.file}:${site.line}`
}

function renderHuman(report) {
  const lines = []
  lines.push('Host contract drift check — packages/control-hub')
  lines.push(`  asar:      ${report.host.asar}`)
  lines.push(`  host:      ${report.host.name ?? 'unknown'} ${report.host.version ?? ''}`.trimEnd())
  lines.push(`  contracts: ${report.contractsFile}`)
  lines.push(`  manifest:  ${report.dependencyAlignment.manifest}`)
  lines.push(`  packages:  ${report.packages.join(', ')}`)
  lines.push('')
  lines.push('Method surface (expected arity is read from contracts.ts)')
  const head = `  ${pad('CONTRACT.METHOD', 38)}${pad('EXPECTED', 19)}${pad('HOST', 20)}${pad('RESULT', 10)}HOST SITE`
  lines.push(head)
  lines.push('  ' + '-'.repeat(head.length - 2))
  for (const entry of report.checks.filter((check) => check.family === 'method')) {
    const host = entry.host === null ? '(not found)' : describeHost(entry.host)
    const expected = entry.expected === null ? '(not declared)' : describeSignature(entry.expected)
    lines.push(
      `  ${pad(`${entry.contract}.${entry.method}`, 38)}${pad(expected, 19)}${pad(host, 20)}${pad(RESULT_LABEL[entry.severity], 10)}${siteLabel(entry.site)}`,
    )
  }
  lines.push('')
  lines.push('Wire fields')
  const fieldHead = `  ${pad('CHECK', 42)}${pad('RESULT', 10)}HOST SITE`
  lines.push(fieldHead)
  lines.push('  ' + '-'.repeat(fieldHead.length - 2))
  for (const entry of report.checks.filter((check) => check.family === 'field')) {
    lines.push(`  ${pad(entry.id, 42)}${pad(RESULT_LABEL[entry.severity], 10)}${siteLabel(entry.site)}`)
  }
  lines.push('')
  lines.push(`Host sites are @deepseek-ai/dsh-<package>/<file>:<line> inside the asar.`)
  lines.push('')
  lines.push('Dependency alignment (devDependencies vs the version the installed host ships)')
  const dependencyHead = `  ${pad('PACKAGE', 34)}${pad('DECLARED', 14)}${pad('HOST', 14)}${pad('RESULT', 10)}NOTE`
  lines.push(dependencyHead)
  lines.push('  ' + '-'.repeat(dependencyHead.length - 2))
  for (const entry of report.dependencyAlignment.checks) {
    const row = `  ${pad(entry.name, 34)}${pad(entry.declared, 14)}${pad(entry.host ?? '(not shipped)', 14)}${pad(RESULT_LABEL[entry.severity], 10)}${entry.reason}`
    lines.push(row.trimEnd())
  }

  const findings = [
    ...report.checks.filter((check) => check.severity !== SEVERITY.OK),
    ...report.dependencyAlignment.checks.filter((check) => check.severity !== SEVERITY.OK),
  ]
  lines.push('')
  if (findings.length === 0) {
    lines.push('No drift: every declared contract method and wire field matches the installed host.')
    lines.push('Dependency alignment: every @deepseek-ai devDependency matches the version the host ships.')
  } else {
    lines.push(`Findings (${findings.length})`)
    for (const finding of findings) {
      const where = finding.family === 'method'
        ? `${finding.contract}.${finding.method}`
        : finding.family === 'dependency'
          ? `${finding.name} (devDependency)`
          : finding.id
      lines.push(`  [${RESULT_LABEL[finding.severity]}] ${where}`)
      lines.push(`    ${finding.message}`)
      if (finding.family === 'dependency') continue
      if (finding.contractSite !== undefined && finding.contractSite !== null) {
        lines.push(`    host site: ${siteLabel(finding.site)}; contract site: contracts.ts:${finding.contractSite.line}`)
      } else {
        lines.push(`    host site: ${siteLabel(finding.site)}`)
      }
      if (finding.why !== undefined) lines.push(`    why it matters: ${finding.why}`)
    }
    lines.push('')
    lines.push('BREAKING means a declared call no longer lines up with the host and must be fixed.')
    lines.push('DRIFT means a name or shape moved; confirm it against the host source before changing the contract.')
  }
  lines.push('')
  lines.push(
    `Summary: ${report.summary.total} checks — OK ${report.summary.ok}, DRIFT ${report.summary.drift}, BREAKING ${report.summary.breaking}`,
  )
  const dependency = report.dependencyAlignment.summary
  lines.push(
    `Dependency summary: ${dependency.total} checks — OK ${dependency.ok}, DRIFT ${dependency.drift}, BREAKING ${dependency.breaking}`,
  )
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { asar: undefined, dump: undefined, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--asar') {
      options.asar = argv[i + 1]
      i += 1
      if (options.asar === undefined) throw new UsageError('--asar needs a path')
    } else if (arg.startsWith('--asar=')) options.asar = arg.slice('--asar='.length)
    else if (arg === '--dump') {
      options.dump = argv[i + 1]
      i += 1
      if (options.dump === undefined) throw new UsageError('--dump needs a directory')
    } else if (arg.startsWith('--dump=')) options.dump = arg.slice('--dump='.length)
    else if (arg.startsWith('-')) throw new UsageError(`unknown option: ${arg}`)
    else throw new UsageError(`unexpected argument: ${arg}`)
  }
  return options
}

function helpText() {
  return [
    'Usage: node scripts/check-host-contracts.mjs [options]',
    '',
    'Options:',
    '  --asar <path>   path to the DSH app.asar (default: $DSH_ASAR, then the',
    '                  per-user DeepSeek Harness install directory)',
    '  --dump <dir>    also write the extracted host sources under <dir>',
    '  --json          print the report as JSON instead of a table',
    '  -h, --help      show this help',
    '',
    'Checks come in two families, summarized separately: the contract surface',
    '(methods and wire fields) and the dependency alignment between the plugin',
    "manifest's devDependencies and the versions the installed host ships.",
    '',
    'Exit codes: 0 nothing to fix (OK, or DRIFT only), 1 any BREAKING finding,',
    '            2 host not readable.',
  ].join('\n')
}

/** Resolve the asar path from the CLI, the environment, then the default install. */
function resolveAsarPath(options) {
  const candidates = []
  if (options.asar !== undefined) candidates.push({ path: options.asar, source: '--asar' })
  else {
    if (process.env.DSH_ASAR !== undefined && process.env.DSH_ASAR !== '') {
      candidates.push({ path: process.env.DSH_ASAR, source: 'DSH_ASAR' })
    }
    const programs = process.env.LOCALAPPDATA ?? process.env.APPDATA
    if (programs !== undefined && programs !== '') {
      candidates.push({
        path: join(programs, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar'),
        source: 'default install path',
      })
    }
  }
  for (const candidate of candidates) if (exists(candidate.path)) return candidate
  const wanted = candidates.map((candidate) => `  - ${candidate.path} (${candidate.source})`).join('\n')
  throw new ToolError(
    candidates.length === 0
      ? 'cannot locate the DSH app.asar: pass --asar <path> or set DSH_ASAR'
      : `cannot locate the DSH app.asar; tried:\n${wanted}\nPass --asar <path> or set DSH_ASAR to the installed app.asar.`,
  )
}

function exists(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function readHostIdentity(asar) {
  try {
    const runtime = asarNode(asar, ['dsh', 'package.json'])
    for (const node of [runtime, asarNode(asar, ['package.json'])]) {
      if (node === undefined) continue
      const parsed = JSON.parse(asarReadFile(asar, node).toString('utf8'))
      if (typeof parsed.version === 'string') return { name: parsed.name, version: parsed.version }
    }
  } catch {
    // the identity is a nicety; a failure here must not fail the check
  }
  return { name: null, version: null }
}

function writeDump(dumpDir, packages) {
  for (const pkg of packages) {
    for (const file of pkg.files) {
      const destination = join(dumpDir, pkg.name, ...file.path.split('/'))
      mkdirSync(dirname(destination), { recursive: true })
      writeFileSync(destination, file.text)
    }
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${helpText()}\n`)
    return 0
  }

  const contractSource = (() => {
    try {
      return readFileSync(CONTRACTS_FILE, 'utf8')
    } catch (error) {
      throw new ToolError(`cannot read ${CONTRACTS_FILE}: ${error.code ?? error.message}`)
    }
  })()

  const resolved = resolveAsarPath(options)
  const asar = openAsar(resolved.path)
  const packages = new Map()
  try {
    for (const name of HOST_PACKAGES) packages.set(name, readPackage(asar, name))
    const found = [...packages.values()].filter((pkg) => pkg.files.length > 0)
    if (found.length === 0) {
      throw new ToolError(
        `no @deepseek-ai packages found inside ${asar.path}; is this a DSH installation?\nLooked under: ${PACKAGE_ROOTS.join(', ')}`,
      )
    }
    if (options.dump !== undefined) writeDump(resolve(options.dump), found)
    const hostIdentity = readHostIdentity(asar)

    const checks = []

    // --- contract method surface -------------------------------------------
    const contractMethods = readContractMethods(contractSource)
    if (contractMethods.length === 0) {
      throw new ToolError(`could not parse any method declaration out of ${CONTRACTS_FILE}`)
    }
    const contractIndex = new Map(contractMethods.map((entry) => [`${entry.contract}.${entry.method}`, entry]))
    const checkIndex = new Map(METHOD_CHECKS.map((entry) => [`${entry.contract}.${entry.method}`, entry]))

    // coverage, both ways: the list must not fall behind the contract file
    for (const [key, entry] of contractIndex) {
      if (!checkIndex.has(key)) {
        checks.push({
          family: 'method',
          contract: entry.contract,
          method: entry.method,
          expected: { params: entry.params, awaitable: entry.awaitable },
          host: null,
          site: null,
          severity: 'BREAKING',
          message: `contracts.ts declares this method (contracts.ts:${entry.line}) but the checker has no METHOD_CHECKS entry for it — add one`,
        })
      }
    }
    for (const [key, entry] of checkIndex) {
      if (!contractIndex.has(key)) {
        checks.push({
          family: 'method',
          contract: entry.contract,
          method: entry.method,
          expected: null,
          host: null,
          site: null,
          severity: 'BREAKING',
          message: `the checker expects ${key} but contracts.ts no longer declares it — the contract and this list are out of sync`,
        })
      }
    }

    // --- the real host declarations ----------------------------------------
    for (const [key, expected] of contractIndex) {
      const check = checkIndex.get(key)
      if (check === undefined) continue
      const pkg = packages.get(check.pkg)
      if (pkg === undefined || pkg.files.length === 0) {
        checks.push({
          family: 'method',
          contract: expected.contract,
          method: expected.method,
          expected: { params: expected.params, awaitable: expected.awaitable },
          host: null,
          site: null,
          severity: 'BREAKING',
          message: `@deepseek-ai/${check.pkg} is not readable in this host build (looked for ${pkg?.missing?.join(' and ') ?? check.pkg}); cannot verify this method`,
        })
        continue
      }
      let candidates = findDeclarations(pkg, expected.method)
      if (check.anchor !== undefined) candidates = candidates.filter((candidate) => candidate.signatureText.includes(check.anchor))
      if (candidates.length === 0) {
        const loose = findDeclarations(pkg, expected.method)
        checks.push({
          family: 'method',
          contract: expected.contract,
          method: expected.method,
          expected: { params: expected.params, awaitable: expected.awaitable },
          host: null,
          site: null,
          severity: 'BREAKING',
          message: loose.length === 0
            ? `@deepseek-ai/${check.pkg} declares no \`${expected.method}\` at all`
            : `@deepseek-ai/${check.pkg} has ${loose.length} \`${expected.method}\` declaration(s) but none matches the expected anchor "${check.anchor}" (first: ${loose[0].file}:${loose[0].line})`,
        })
        continue
      }
      // A method may be declared more than once (interface, class, client
      // model). The contract holds if any declaration is compatible; among the
      // compatible ones prefer an exact arity match, and prefer the service or
      // entity declaration over a `client/` view of the same name, so the
      // reported site is the declaration that would actually run.
      const verdicts = candidates
        .map((candidate) => ({ candidate, verdict: compareMethod(expected, candidate) }))
        .map((entry, index) => ({
          ...entry,
          index,
          rank: (entry.verdict.severity === 'OK' ? 0 : 2)
            + (entry.candidate.params === expected.params ? 0 : 1)
            + (CLIENT_VIEW.test(entry.candidate.file) ? 1 : 0),
        }))
        .sort((left, right) => left.rank - right.rank || left.index - right.index)
      const best = verdicts[0]
      checks.push({
        family: 'method',
        contract: expected.contract,
        method: expected.method,
        expected: { params: expected.params, awaitable: expected.awaitable },
        host: { ...best.candidate, candidateCount: candidates.length },
        site: { package: best.candidate.package, file: best.candidate.file, line: best.candidate.line },
        severity: best.verdict.severity,
        message: best.verdict.message,
      })
    }

    // --- wire fields --------------------------------------------------------
    for (const check of FIELD_CHECKS) {
      const pkg = packages.get(check.pkg)
      if (pkg === undefined || pkg.files.length === 0) {
        checks.push({
          family: 'field',
          id: check.id,
          contract: check.contract,
          why: check.why,
          site: null,
          severity: 'DRIFT',
          message: `@deepseek-ai/${check.pkg} is not readable in this host build; cannot verify this field`,
        })
        continue
      }
      const verdict = compareField(check, pkg, contractSource)
      checks.push({
        family: 'field',
        id: check.id,
        contract: check.contract,
        why: check.why,
        site: verdict.site === null ? null : { package: check.pkg, file: verdict.site.file, line: verdict.site.line },
        contractSite: verdict.contractSite === null ? null : { file: 'contracts.ts', line: verdict.contractSite.line },
        severity: verdict.severity,
        message: verdict.message,
      })
    }

    // --- dependency alignment ----------------------------------------------
    const dependencyAlignment = checkDependencyAlignment(asar)

    const summary = summarize(checks)
    const report = {
      tool: 'check-host-contracts',
      generatedAt: new Date().toISOString(),
      contractsFile: CONTRACTS_FILE,
      host: { asar: asar.path, asarSource: resolved.source, name: hostIdentity.name, version: hostIdentity.version },
      packages: found.map((pkg) => `${pkg.name} (${pkg.files.length} files)`),
      checks,
      summary,
      dependencyAlignment,
    }
    // Only BREAKING blocks: a DRIFT still needs a human decision, but it is not
    // proof that the plugin cannot run against the installed host.
    const exitCode = summary.breaking + dependencyAlignment.summary.breaking === 0 ? 0 : 1
    if (options.json) process.stdout.write(`${JSON.stringify({ ...report, exitCode }, null, 2)}\n`)
    else process.stdout.write(`${renderHuman(report)}\n`)
    return exitCode
  } finally {
    closeAsar(asar)
  }
}

let exitCode
try {
  exitCode = main()
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`check-host-contracts: ${error.message}\n\n${helpText()}\n`)
    exitCode = 2
  } else if (error instanceof ToolError) {
    process.stderr.write(`check-host-contracts: ${error.message}\n`)
    exitCode = 2
  } else {
    process.stderr.write(`check-host-contracts: unexpected failure: ${error?.stack ?? error}\n`)
    exitCode = 2
  }
}
process.exitCode = exitCode
