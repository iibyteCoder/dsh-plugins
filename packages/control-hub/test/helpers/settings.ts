/**
 * Helpers for building resolved settings in tests.
 *
 * Tests never hand-build a `ResolvedSettings`: they describe the profile
 * config they care about and let the real resolver apply the defaults, so a
 * broken default is caught by the tool suites too.
 *
 * The tool layer takes a `SettingsReader` rather than a value, because a real
 * plugin reads the config again before each execution. A unit test that wants
 * one fixed configuration wraps the resolved value with {@link fixedSettings};
 * a test that wants to prove a live config does the opposite and hands in a
 * reader that returns a different value on the next call.
 */
import { resolveSettings, type ResolvedSettings, type SettingsReader } from '../../src/config/resolve.js'
import type { ToolName } from '../../src/shared/enums.js'

/** Raw per-tool patches keyed by tool name. */
export type ToolPolicyPatches = Record<string, Readonly<Record<string, unknown>>>

/** Build resolved settings from a raw partial config. */
export function createSettings(
  tools: ToolPolicyPatches = {},
  extra: {
    readonly ownership?: Readonly<Record<string, unknown>>
    readonly permission?: Readonly<Record<string, unknown>>
    readonly filters?: Readonly<Record<string, unknown>>
  } = {},
): ResolvedSettings {
  return resolveSettings({ tools, ...extra })
}

/** Wrap one resolved value as the reader the tool factories expect. */
export function fixedSettings(settings: ResolvedSettings): SettingsReader {
  return () => settings
}

/** Build settings that only override one tool. */
export function settingsFor(
  name: ToolName,
  patch: Readonly<Record<string, unknown>> = {},
): ResolvedSettings {
  return createSettings({ [name]: patch })
}
