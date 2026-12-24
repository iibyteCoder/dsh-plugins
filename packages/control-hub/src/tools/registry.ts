/**
 * Tool registry: the single place that fixes the registration order of the
 * nineteen control-hub tools and drops the ones disabled by the profile config.
 */
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import type { SettingsReader } from '../config/resolve.js'
import type { HostContext } from '../shared/types.js'
import { ToolName } from '../shared/enums.js'
import { createSessionCreateTool } from './create.js'
import { createManageTools } from './manage.js'
import { createReadTools } from './read.js'
import { createSearchTool } from './search.js'
import { createSendTools } from './send.js'
import { createWorkspaceTools } from './workspace.js'

/**
 * Build every enabled tool bound to one host context and one settings reader.
 *
 * `enabled: false` means "do not register": the tool is absent from the model's
 * tool table instead of failing at call time. That decision is taken once, from
 * the settings current when the plugin mounts; a later `enabled` change needs a
 * reload to resize the registration surface, while every other setting is read
 * again by the tool itself before it runs.
 */
export function createTools(ctx: HostContext, readSettings: SettingsReader): ToolDefinition[] {
  const tools = [
    ...createReadTools(ctx, readSettings),
    createSessionCreateTool(ctx, readSettings),
    ...createManageTools(ctx, readSettings),
    ...createSendTools(ctx, readSettings),
    createSearchTool(ctx, readSettings),
    ...createWorkspaceTools(ctx, readSettings),
  ]
  const enabled = readSettings()
  return tools.filter((tool) => enabled.tools[tool.name as ToolName].enabled)
}
