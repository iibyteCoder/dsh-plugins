/**
 * The `defineTool` conventions shared by every control-hub tool.
 *
 * `defineTool` takes a per-property schema DSL, compiles it to the JSON Schema
 * the host enforces, and validates the arguments before `execute` runs. That
 * leaves a few things every tool would otherwise spell again, so they are
 * stated once here:
 *
 * - {@link textOutput} — the one output projection (a tool result is a string);
 * - {@link StringParameter} and its variants — the declared value type of one
 *   argument, so a property map says what an argument means and not how a JSON
 *   Schema node is spelled;
 * - {@link optionsHint} — the description suffix of a closed value set, derived
 *   from the set itself so a value cannot be advertised in one place and
 *   accepted in another;
 * - {@link withConfirm} — the `confirm` argument, which only exists when the
 *   resolved policy can actually demand it;
 * - {@link coerceArguments} / {@link withTolerantArguments} — the plugin's
 *   historical argument contract, which the JSON Schema subset cannot express:
 *   a malformed scalar reads as "not provided" instead of failing the call.
 *
 * Anything the coercion cannot mean is left for the host to reject, so a value
 * outside a closed set still fails the call with the host's own message listing
 * the accepted spellings — the schema, not a hand-written branch, is the single
 * source of truth for what a closed set accepts.
 */
import type {
  InferArgs,
  ParameterPropertySpec,
  ParameterSchemaSpec,
  ToolDefinition,
} from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'

import type { ConfirmPolicy } from '../config/resolve.js'
import { renderText } from '../format/renders.js'
import { asToolArgs, nonEmptyString } from '../shared/args.js'
import { toErrorText } from '../shared/errors.js'
import type { ToolArgs } from '../shared/types.js'

/** The `output` block every control-hub tool declares. */
export interface ToolTextOutput {
  /** A tool result is one plain string. */
  readonly schema: { readonly type: 'string' }
  /** Project that string as the single text block the model reads. */
  readonly render: (args: unknown, value: unknown) => ContentBlock[]
}

/** The output projection shared by every tool: the result string as text. */
export function textOutput(): ToolTextOutput {
  return { schema: { type: 'string' }, render: renderText }
}

/**
 * Render a closed value set as a parameter-description suffix.
 *
 * A JSON Schema `enum` constrains the value but is not part of the text the
 * model reads, so the accepted spellings are also spelled out in the
 * description. Both come from the same array, so adding a member changes the
 * schema and the description together.
 */
export function optionsHint(values: readonly string[]): string {
  return `One of: ${values.join(', ')}.`
}

/**
 * One string argument of a declared property map.
 *
 * The value type of an argument is the same in every tool, so naming it once
 * keeps a property map about meaning (`description`) instead of JSON Schema
 * spelling, and gives `defineTool` the literal type it infers arguments from.
 */
export interface StringParameter {
  readonly type: 'string'
  readonly description: string
}

/** A {@link StringParameter} the host rejects the call without. */
export interface RequiredStringParameter extends StringParameter {
  readonly required: true
}

/** A {@link StringParameter} whose requiredness the resolved policy decides. */
export interface ConditionalStringParameter extends StringParameter {
  /** Present only when the policy makes this argument required. */
  readonly required?: true
}

/** One boolean argument of a declared property map. */
export interface BooleanParameter {
  readonly type: 'boolean'
  readonly description: string
}

/**
 * Add the `confirm` argument to a declared property map.
 *
 * `confirm` only exists in the schema when the policy can actually demand it, so
 * a tool with `confirm: never` neither advertises nor accepts a confirmation it
 * would ignore. The wording of every verb comes from {@link confirmText}.
 */
export function withConfirm<M extends { readonly confirm?: BooleanParameter }>(
  parameters: M,
  confirm: ConfirmPolicy,
  verb: string,
): M {
  if (confirm === 'never') return parameters
  return {
    ...parameters,
    confirm: { type: 'boolean', description: confirmText(confirm, verb) },
  }
}

/** The `confirm` guidance of one verb, as the resolved policy decides it. */
export function confirmText(confirm: ConfirmPolicy, verb: string): string {
  return confirm === 'always'
    ? `Must be true to ${verb} any session.`
    : `Must be true to ${verb} a session the caller did not create.`
}

/** Read one tool's raw arguments into the values its schema declares. */
export type ArgumentReader = (rawArgs: unknown) => ToolArgs

/**
 * Decode raw arguments into the values the tool's schema declares.
 *
 * This is the single place that encodes the plugin's argument tolerance, which
 * the model-facing schema cannot express:
 *
 * - a string value is trimmed, and a non-string or blank value reads as absent
 *   — except for a required value, which materializes as `''` so the tool body
 *   reports its own "is required" text instead of the host's generic
 *   "missing required property" message;
 * - an integer value is truncated, and a non-numeric value reads as absent, so
 *   the tool falls back to its configured default (the configured bounds are
 *   clamped by the tool itself, not here);
 * - a boolean value counts only when it is an actual boolean;
 * - a blank member of a closed set reads as absent, because the set has no
 *   blank spelling and the configured default is the answer instead;
 * - an undeclared argument is dropped.
 *
 * Every surviving value satisfies the declared schema, so the `defineTool` gate
 * is left with the one job it can do better than a hand-written branch: reject
 * a value that names no member of a closed set.
 */
export function coerceArguments<S extends ParameterSchemaSpec>(
  parameters: S,
  rawArgs: unknown,
): InferArgs<S> {
  const source = asToolArgs(rawArgs)
  const decoded: Record<string, unknown> = {}
  for (const [name, property] of Object.entries(parameters)) {
    const value = coerceValue(property, source[name])
    if (value !== undefined) decoded[name] = value
  }
  // The loop projects exactly the declared properties with their declared value
  // types; `InferArgs` describes that projection statically and cannot be
  // derived from a runtime walk.
  return decoded as InferArgs<S>
}

/**
 * Wrap a `defineTool` definition so the outward `execute` keeps the plugin's
 * argument contract and never throws.
 *
 * The arguments are decoded first (see {@link coerceArguments}) and then
 * validated by the host definition; a rejection — a value outside a closed set,
 * a required value that is missing — is rendered as the tool's own text
 * (`control-hub: …`) instead of escaping as an exception, matching every other
 * failure path in the plugin.
 */
export function withTolerantArguments(
  definition: ToolDefinition,
  readArguments: ArgumentReader,
): ToolDefinition {
  return {
    ...definition,
    async execute(rawArgs, exec) {
      try {
        return await definition.execute(readArguments(rawArgs), exec)
      } catch (error) {
        return toErrorText(error)
      }
    },
  }
}

/** Decode one declared property; `undefined` means "not provided". */
function coerceValue(property: ParameterPropertySpec, raw: unknown): unknown {
  // A `oneOf` root has no single value type to coerce; it is taken as it came.
  if (!('type' in property)) return raw

  switch (property.type) {
    case 'string': {
      const text = nonEmptyString(raw)
      if (text !== '') return text
      // A closed set has no blank spelling, so a blank value means "absent" and
      // the declared default applies.
      if (property.enum !== undefined) return undefined
      // A required value materializes as `''`: the tool then reports its own
      // "is required" text instead of the host's generic missing-property one.
      return property.required === true ? '' : undefined
    }
    case 'integer': {
      const number = readNumber(raw)
      return number === undefined ? undefined : Math.trunc(number)
    }
    case 'number':
      return readNumber(raw)
    case 'boolean':
      return typeof raw === 'boolean' ? raw : undefined
    default:
      return raw
  }
}

/** A finite number read from one decoded scalar, or `undefined` when there is none. */
function readNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const number = Number(raw)
  return Number.isFinite(number) ? number : undefined
}
