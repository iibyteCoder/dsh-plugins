/**
 * Metadata of this package's browser half: the identities the Host, the Plugins
 * page, and the bundle must agree on. They live in one place so the module id
 * the Host serves the bundle under, the Cordis plugin name, and the keyed slot
 * entry that makes the page show a configuration section cannot drift apart.
 */

/**
 * npm package name. It is simultaneously the browser module id the Host serves
 * `lib/client.js` under, the Cordis plugin name, and the key the Plugins page
 * looks up in its `plugins.bundle.config` ledger (that page keys a bundle's own
 * configuration by npm package name, not by profile entry id).
 */
export const CLIENT_NAME = 'dsh-session-hub'

/**
 * Cordis services required before this browser half may register anything.
 * `slots` is the UI slot registry the Plugins page declares its configuration
 * slot in; no other service is touched by the skeleton.
 */
export const CLIENT_INJECT: readonly string[] = ['slots']

/**
 * The slot a bundle's own configuration registers into: `kind: 'keyed'`,
 * `scope: 'root'`, declared by `@deepseek-ai/dsh-client-ui-plugin-manager`.
 * The Plugins page renders it on the bundle's detail page between the
 * description and the bundle's rows, only while an entry is registered under
 * the bundle's package name.
 */
export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config'
