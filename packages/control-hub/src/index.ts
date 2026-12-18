/**
 * dsh-control-hub — cross-session tools for DeepSeek Harness.
 *
 * Host plugin entry point. `apply` validates the profile config through the
 * exported `Config` schema, registers only the tools the config enables, and
 * hands the tool layer a way to read the settings again whenever it needs them.
 *
 * The config is live, not a mount-time snapshot: the four policy nodes the
 * schema marks volatile arrive as references the settings service can update in
 * place, and the loader does that without remounting the plugin. So the
 * registration decision (`enabled`) is taken once here, while every policy a
 * tool applies when it runs is resolved from the current values — a settings
 * edit takes effect on the next tool call, except that flipping `enabled`
 * needs a reload to add or remove the tool itself.
 */
import type { Context } from '@deepseek-ai/cordis'

import { resolveSettings, type SettingsReader } from './config/resolve.js'
import { createTools } from './tools/registry.js'

export { CONFIG_NAMESPACE } from './config/namespace.js'
export { Config } from './config/schema.js'

export const name = 'control-hub'

export const inject = ['tools']

/**
 * Mount the plugin.
 *
 * @param ctx - Cordis context provided by the DSH host.
 * @param config - The host-validated config: the four policy nodes are live
 * references, and any invalid value falls back to its per-tool default instead
 * of throwing. A plain object (as tests pass) is read the same way.
 */
export function apply(ctx: Context, config?: unknown): void {
  const tools = ctx?.tools
  if (tools === undefined || typeof tools.register !== 'function') return

  const readSettings: SettingsReader = () => resolveSettings(config)
  for (const tool of createTools(ctx, readSettings)) {
    tools.register(tool)
  }
}
