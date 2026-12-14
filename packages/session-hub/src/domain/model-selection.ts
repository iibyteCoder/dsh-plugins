/**
 * Model-selection resolution.
 *
 * The host can select a model by provider + id, or look it up in its catalog.
 * The rules are stated once here so `session_create` and `session_update`
 * cannot disagree about when a request is incomplete, ambiguous or unknown.
 */
import type {
  ModelCatalogGroup,
  ModelCatalogModel,
  ModelCatalogValue,
} from '../host/contracts.js'
import { modelControllerOf } from '../host/services.js'
import { nonEmptyString } from '../shared/args.js'
import { HostService } from '../shared/enums.js'
import { errorMessage, sessionHubText } from '../shared/errors.js'
import type {
  HostContext,
  ModelSelection,
  ModelSelectionArgs,
  ModelSelectionOutcome,
} from '../shared/types.js'

/**
 * True when any model-selection argument carries a value.
 *
 * Both `session_create` and `session_update` need the same answer to "did the
 * caller ask for a model at all?", so the rule lives next to the resolution
 * instead of being restated in each tool.
 */
export function hasModelRequest(args: ModelSelectionArgs): boolean {
  return (
    nonEmptyString(args.provider) !== '' ||
    nonEmptyString(args.model) !== '' ||
    nonEmptyString(args.reasoning_effort) !== ''
  )
}

/**
 * Resolve the arguments of a model change into a `selectModel` request.
 *
 * Rules:
 * - no model arguments at all → `null` (nothing to do);
 * - a model without a provider → look it up in the host's model catalog and
 *   accept the sole provider that offers it;
 * - an unknown or ambiguous model, a missing catalog service, a catalog payload
 *   without groups, or a failing catalog call → `{ error }`.
 */
export async function resolveModelSelection(
  ctx: HostContext,
  args: ModelSelectionArgs,
): Promise<ModelSelectionOutcome> {
  const provider = nonEmptyString(args.provider)
  const model = nonEmptyString(args.model)
  const reasoningEffort = nonEmptyString(args.reasoning_effort)

  if (provider === '' && model === '' && reasoningEffort === '') return null
  if (model === '' && reasoningEffort !== '') {
    return { error: sessionHubText('reasoning_effort requires model') }
  }
  if (model === '' && provider !== '') {
    return { error: sessionHubText('provider requires model') }
  }

  if (provider !== '') {
    return { selection: buildSelection(provider, model, reasoningEffort) }
  }

  // DSH 0.3 moved the catalog off `sessionController` onto its own service, so
  // an older or newer host may not provide it; its absence means the catalog
  // cannot be read, not that the requested model does not exist.
  const modelController = modelControllerOf(ctx)
  if (modelController === undefined) {
    return {
      error: sessionHubText(
        `model catalog unavailable: ${HostService.ModelController} service is unavailable in this profile`,
      ),
    }
  }

  let catalog: ModelCatalogValue | undefined
  try {
    catalog = await modelController.catalog()
  } catch (error) {
    return { error: sessionHubText(`model catalog unavailable: ${errorMessage(error)}`) }
  }

  const groups = providerGroupsOf(catalog)
  if (groups === undefined) {
    return {
      error: sessionHubText('model catalog unavailable: the host returned no provider groups'),
    }
  }

  const providers = providersForModel(groups, model)
  if (providers.length === 0) {
    return { error: sessionHubText(`model "${model}" is not routable`) }
  }
  if (providers.length > 1) {
    return {
      error: sessionHubText(`model "${model}" is offered by multiple providers; pass provider`),
    }
  }
  return { selection: buildSelection(providers[0] ?? '', model, reasoningEffort) }
}

function buildSelection(provider: string, model: string, reasoningEffort: string): ModelSelection {
  return reasoningEffort === ''
    ? { provider, model }
    : { provider, model, reasoningEffort }
}

/**
 * The provider groups of a catalog payload, or `undefined` when it has none.
 *
 * An empty list is a valid answer — nothing is routable right now — so only a
 * missing or non-array `groups` is reported as an unavailable catalog.
 */
function providerGroupsOf(
  catalog: ModelCatalogValue | undefined,
): readonly ModelCatalogGroup[] | undefined {
  const groups = catalog?.groups
  return Array.isArray(groups) ? groups : undefined
}

/**
 * Collect the distinct provider ids whose catalog group offers `model`.
 *
 * A group's `id` is the provider id and each of its `models[].id` is a model id;
 * the host nests them that way in every catalog shape it has served so far.
 */
function providersForModel(groups: readonly ModelCatalogGroup[], model: string): string[] {
  const providers: string[] = []
  for (const group of groups) {
    const provider = nonEmptyString(group?.id)
    if (provider === '' || providers.includes(provider)) continue
    const models: readonly ModelCatalogModel[] = Array.isArray(group?.models)
      ? group.models
      : []
    if (models.some((candidate) => candidate?.id === model)) providers.push(provider)
  }
  return providers
}
