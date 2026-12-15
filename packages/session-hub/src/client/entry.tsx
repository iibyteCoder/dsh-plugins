/**
 * Browser half of `dsh-session-hub`: the plugin object the client module
 * system materializes from `lib/client.js`.
 *
 * This module is the only place where the browser context and the configuration
 * section meet. The slot itself is rendered with `{ view: 'page' }` and nothing
 * else — a `plugins.bundle.config` entry is handed the page's view and no form —
 * so the settings gateway is built here, from the services the context exposes,
 * and reaches the component through the entry's inject face:
 *
 * ```
 * ctx.configForms            form + describe mirror   ┐
 * ctx.settingsSchema         schema rehydration       ├─ transport/host.ts bridge
 * ctx.remote.settings        mutate / replace / describe ┘
 *                                                        ↓
 *                                      createSettingsGateway → ConfigPanel
 * ```
 *
 * Two failure modes are handled rather than thrown:
 *
 * - the deployment composes no settings service, or serves no form for this
 *   namespace: the bridge is `undefined`, the section renders its unavailable
 *   line, and the widget still appears on the page;
 * - the slot registration itself throws (the Plugins page is another plugin and
 *   may be absent): the error is logged and the rest of this plugin's client
 *   half is unaffected.
 */
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLE_CONFIG_SLOT, CLIENT_INJECT, CLIENT_NAME } from './plugin.js'
import { createSettingsGateway, type SettingsGatewayFace } from './transport/gateway.js'
import { createHostBridge } from './transport/host.js'
import { ConfigPanel } from './ui/ConfigPanel.js'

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
 *
 * The gateway is built on first render rather than here: by then every
 * `immediately` plugin (including the settings provider this one depends on)
 * has applied, while `apply` itself may run before the settings service exists.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: Context): void {
  let gateway: SettingsGatewayFace | undefined

  /**
   * Build the gateway once, or report that this deployment cannot serve the page.
   * @returns the gateway, or `undefined` when the settings services are absent.
   */
  const settingsGateway = (): SettingsGatewayFace | undefined => {
    if (gateway !== undefined) return gateway
    try {
      const bridge = createHostBridge(ctx)
      if (bridge !== undefined) gateway = createSettingsGateway(bridge)
    } catch (error) {
      console.error(`${CLIENT_NAME}: the settings bridge could not be built`, error)
    }
    return gateway
  }

  try {
    ctx.effect(
      () => () => {
        gateway?.dispose()
        gateway = undefined
      },
      `${CLIENT_NAME}: configuration gateway`,
    )
    ctx.effect(
      () => ctx.slots.inject(BUNDLE_CONFIG_SLOT, () => ctx.slots.register({
        name: BUNDLE_CONFIG_SLOT,
        // Keyed slot: the key must be the npm package name, which is what the
        // Plugins page checks against the open bundle.
        key: CLIENT_NAME,
        registrant: CLIENT_NAME,
        // The renderer spreads this face onto the component as plain props.
        inject: () => ({ gateway: settingsGateway() }),
      }, ConfigPanel)),
      `${CLIENT_NAME}: bundle configuration`,
    )
  } catch (error) {
    console.error(`${CLIENT_NAME}: the bundle configuration section could not be registered`, error)
  }
}
