/**
 * `session_search`: full-text search across indexed sessions.
 *
 * Read-only: it never asks for confirmation. The configured `scope` and
 * filters only narrow which sessions the host index is asked about, and that
 * scoping is owned by `domain/search.ts`.
 *
 * The parameters are declared as a `defineTool` property map, so the host
 * compiles the JSON Schema from it and validates every call before the body
 * runs.
 */
import {
  defineTool,
  type InferArgs,
  type ParameterSchemaSpec,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'

import type { ResolvedSettings, ResolvedToolPolicy, SettingsReader } from '../config/resolve.js'
import { searchSessions } from '../domain/search.js'
import { renderSearchResults } from '../format/renders.js'
import { integerOption } from '../shared/args.js'
import { ToolName } from '../shared/enums.js'
import { controlHubText } from '../shared/errors.js'
import { callerCwdOf, callerIdOf } from '../shared/exec.js'
import { SEARCH_MAX_LIMIT, SEARCH_MIN_LIMIT } from '../shared/limits.js'
import { cwdKey } from '../shared/paths.js'
import type { HostContext, ToolExecContext } from '../shared/types.js'
import { coerceArguments, textOutput, withTolerantArguments } from './tool-definition.js'

const SESSION_SEARCH_DESCRIPTION = [
  'Search session text and return the best match per session, with its id, title and matching snippet.',
  "Requires the deployment's session-query index; when that index is disabled this tool reports the reason instead of results.",
].join(' ')

const SCOPED_DESCRIPTIONS: Readonly<Record<ResolvedToolPolicy['scope'], string>> = {
  all: '',
  workspace: 'Only sessions whose cwd matches the calling session are searched.',
  owned: 'Only sessions created by the calling session are searched.',
}

/** The parameter contract of `session_search`; only the limit default comes from the config. */
function sessionSearchParameters(policy: ResolvedToolPolicy) {
  return {
    query: {
      type: 'string',
      description: 'Text to search for across session events.',
      required: true,
    },
    limit: {
      type: 'integer',
      description: `Maximum number of hits to return (default ${policy.limit}, max ${SEARCH_MAX_LIMIT}).`,
      default: policy.limit,
    },
    cwd: {
      type: 'string',
      description: 'Exact session cwd to restrict the search to.',
    },
  } as const satisfies ParameterSchemaSpec
}

/** The arguments `session_search` accepts, as its declared schema types them. */
type SessionSearchArguments = InferArgs<ReturnType<typeof sessionSearchParameters>>

/** Build the `session_search` tool bound to a host context and config. */
export function createSearchTool(ctx: HostContext, readSettings: SettingsReader): ToolDefinition {
  const policy = readSettings().tools[ToolName.SessionSearch]
  const parameters = sessionSearchParameters(policy)
  const scoped = SCOPED_DESCRIPTIONS[policy.scope]
  const definition = defineTool({
    name: ToolName.SessionSearch,
    description: scoped === '' ? SESSION_SEARCH_DESCRIPTION : `${SESSION_SEARCH_DESCRIPTION} ${scoped}`,
    parameters,
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = readSettings()
      return executeSessionSearch(ctx, settings, settings.tools[ToolName.SessionSearch], args, exec)
    },
  })
  return withTolerantArguments(definition, (rawArgs) => coerceArguments(parameters, rawArgs))
}

async function executeSessionSearch(
  ctx: HostContext,
  settings: ResolvedSettings,
  policy: ResolvedToolPolicy,
  args: SessionSearchArguments,
  exec: ToolExecContext,
): Promise<string> {
  const query = args.query ?? ''
  if (query === '') return controlHubText('query is required')

  const view = await searchSessions(
    ctx,
    {
      query,
      limit: integerOption(args.limit, policy.limit, SEARCH_MIN_LIMIT, SEARCH_MAX_LIMIT),
      cwd: args.cwd ?? '',
      scope: policy.scope,
      callerId: callerIdOf(exec),
      callerCwdKey: cwdKey(callerCwdOf(exec)),
      filters: settings.filters,
    },
    exec.signal,
  )
  return renderSearchResults(view)
}
