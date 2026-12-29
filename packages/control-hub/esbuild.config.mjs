#!/usr/bin/env node
/**
 * Build the browser half of `dsh-control-hub`: `src/client/entry.tsx` →
 * `lib/client.js`.
 *
 * The Host serves this file as one **classic script** (no `type="module"`) and
 * the page's `window.__ModuleLoader__` facade expects it to call
 * `load({ id, factory })`; the factory is invoked later with the page's module
 * table `require` and must return the plugin object (`apply` / `inject`).
 * esbuild therefore produces ordinary CommonJS, and this script wraps it in
 * exactly that registration call.
 *
 * Shared modules are never bundled: they are resolved by the page's module
 * table, so every `require(...)` the bundle leaves behind must name a module the
 * table already answers. The build fails when the output requires anything
 * outside {@link BASELINE}.
 *
 * Usage: `node esbuild.config.mjs` (from this package's root, after `tsc`).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** Package root: this script's own directory. */
const ROOT = fileURLToPath(new URL('.', import.meta.url))

/** Bundle entry and the one artifact `package.json` exports as `./client`. */
const ENTRY = 'src/client/entry.tsx'
const OUTFILE = 'lib/client.js'
const CLIENT_EXPORT = `./${OUTFILE}`

/** Depth of the source map / syntax baseline: the shell is built for modern browsers. */
const TARGET = 'es2022'

/** The platform identifier the Web consumer accepts in `package.json` `dsh.client.platform`. */
const WEB_PLATFORM = 'web'

/** Window facade the Host's boot injections install before any bundle is requested. */
const LOADER_FACADE = 'window.__ModuleLoader__'

/**
 * Modules the page's shared module table answers, which the bundle must neither
 * bundle nor inline:
 * - the shell's frozen table: `@deepseek-ai/cordis`, `zod`, `@deepseek-ai/dsh-client-store`;
 * - the ids the `immediately` row `@deepseek-ai/dsh-client-ui-react` provides:
 *   `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`,
 *   `@tanstack/react-virtual`;
 * - the module ids of the `immediately` rows `ui-slots`, `ui-primitives`, and
 *   `ui-dockkit` (a package bundle IS its package's client half, so
 *   `<package>/client` resolves to `<package>`).
 */
const BASELINE = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@tanstack/react-virtual',
  '@deepseek-ai/cordis',
  'zod',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

/** Packages whose documented import specifier is their `./client` subpath. */
const CLIENT_SUBPATH_PACKAGES = [
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

/** Every specifier the output may leave to the module table. */
const ALLOWED_REQUIRES = new Set([
  ...BASELINE,
  ...CLIENT_SUBPATH_PACKAGES.map(name => `${name}/client`),
])

/** `require("…")` calls esbuild leaves in the bundle for external modules. */
const REQUIRE_CALL = /\brequire\("([^"]+)"\)/g

/** Read and validate the package manifest the Host reads to find this bundle. */
function readManifest() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const client = pkg.dsh?.client
  if (client?.platform !== WEB_PLATFORM) {
    throw new Error(`package.json dsh.client.platform must be ${JSON.stringify(WEB_PLATFORM)}, found ${JSON.stringify(client?.platform)}`)
  }
  if (client === undefined || pkg.exports?.['./client']?.default !== CLIENT_EXPORT) {
    throw new Error(`package.json exports["./client"].default must be ${JSON.stringify(CLIENT_EXPORT)}`)
  }
  if (typeof pkg.name !== 'string' || pkg.name.length === 0) {
    throw new Error('package.json name must be a non-empty string: it is the browser module id')
  }
  return pkg
}

/**
 * The registration wrapper. `module`/`exports` mirror what esbuild's CommonJS
 * output writes to; `require` is the facade's own module-table resolver.
 * @param pluginId - npm package name, also the module id and slot key.
 * @returns banner and footer text around the esbuild output.
 */
function loaderWrapper(pluginId) {
  const banner = `${LOADER_FACADE}.load({id:${JSON.stringify(pluginId)},factory:(require)=>{`
    + 'var module={exports:{}};var exports=module.exports;'
    + 'Object.defineProperty(exports,Symbol.toStringTag,{value:"Module"});\n'
  const footer = '\n;return module.exports}});\n'
  return { banner, footer }
}

/** Reject a bundle that would ask the page for a module the table does not answer. */
function assertAllowedRequires(code) {
  const found = [...new Set([...code.matchAll(REQUIRE_CALL)].map(match => match[1]))].sort()
  const unknown = found.filter(specifier => !ALLOWED_REQUIRES.has(specifier))
  if (unknown.length > 0) {
    throw new Error(`lib/client.js requires modules outside the page's shared module table: ${unknown.join(', ')}`)
  }
  return found
}

const pkg = readManifest()
const { banner, footer } = loaderWrapper(pkg.name)

await build({
  absWorkingDir: ROOT,
  entryPoints: [ENTRY],
  outfile: OUTFILE,
  bundle: true,
  // Classic-script registration: no ESM syntax may survive, and the wrapper
  // supplies `module`, `exports`, and `require` to the CommonJS output.
  format: 'cjs',
  platform: 'browser',
  target: TARGET,
  jsx: 'automatic',
  external: [...ALLOWED_REQUIRES],
  // Naiwa pose artwork is embedded as data URLs, so the Host needs no extra asset route.
  loader: { '.jpg': 'dataurl', '.webp': 'dataurl' },
  banner: { js: banner },
  footer: { js: footer },
  charset: 'utf8',
  legalComments: 'none',
  sourcemap: false,
  logLevel: 'info',
})

const artifact = readFileSync(join(ROOT, OUTFILE), 'utf8')
const requires = assertAllowedRequires(artifact)
console.log(`lib/client.js ${Buffer.byteLength(artifact)} bytes; module-table requires: ${requires.length === 0 ? '(none)' : requires.join(', ')}`)
