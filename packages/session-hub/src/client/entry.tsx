/**
 * Browser half of `dsh-session-hub`: the plugin object the client module
 * system materializes from `lib/client.js`.
 *
 * Responsibilities stop at registration: this module wires the bundle's
 * configuration section into the Plugins page and renders nothing itself
 * (`ui/ConfigPanel.tsx` owns the markup, `plugin.ts` owns the identities).
 */
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLE_CONFIG_SLOT, CLIENT_INJECT, CLIENT_NAME } from './plugin.ts'
import { ConfigPanel } from './ui/ConfigPanel.tsx'

/** Cordis plugin name: the npm package name the Host serves this bundle under. */
export const name = CLIENT_NAME

/** Cordis services awaited before {@link apply} runs. */
export const inject: readonly string[] = CLIENT_INJECT

/**
 * Register the bundle's configuration section on the Plugins page.
 *
 * `ctx.slots.inject` waits for the page to declare the slot (the Plugins page
 * is another plugin and may load after this one) and re-runs the registration
 * each time the declaration appears; the registration and the wait both belong
 * to this plugin's fiber, so unload removes them.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(
    () => ctx.slots.inject(BUNDLE_CONFIG_SLOT, () => ctx.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      // Keyed slot: the key must be the npm package name, which is what the
      // Plugins page checks against the open bundle.
      key: CLIENT_NAME,
      registrant: CLIENT_NAME,
    }, ConfigPanel)),
    `${CLIENT_NAME}: bundle configuration`,
  )
}
