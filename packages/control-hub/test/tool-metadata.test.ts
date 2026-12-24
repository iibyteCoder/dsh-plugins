/**
 * Host-facing tool metadata declared by the nineteen `defineTool` calls.
 *
 * The host acts on these fields before `execute` runs: `host` decides which
 * execution hosts may call a tool, `isConcurrencySafe` decides whether a
 * sibling call may join a parallel batch, and `timeoutMs` arms the host's
 * cooperative deadline over `exec.signal`. The assertions therefore pin the
 * exact set that is safe to declare, not merely that a field exists.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

import { ToolName } from '../src/shared/enums.js'
import {
  MAX_TIMEOUT_MS,
  MESSAGING_TOOL_TIMEOUT_MS,
  WAIT_TOOL_TIMEOUT_MARGIN_MS,
  WAIT_TOOL_TIMEOUT_MS,
} from '../src/shared/limits.js'
import { createTools } from '../src/tools/registry.js'
import { serviceContext } from './helpers/fixtures.js'
import { createSettings, fixedSettings } from './helpers/settings.js'

/** The four tools whose execute path only reads host state. */
const CONCURRENCY_SAFE_TOOLS: ReadonlySet<string> = new Set([
  ToolName.SessionList,
  ToolName.SessionGet,
  ToolName.SessionSearch,
  ToolName.WorkspaceList,
])

/** Minimal valid arguments for the classifier's own schema check. */
const CONCURRENCY_SAFE_SAMPLES: Readonly<Record<string, Record<string, unknown>>> = {
  [ToolName.SessionList]: {},
  [ToolName.SessionGet]: { session_id: 'caller' },
  [ToolName.SessionSearch]: { query: 'hello' },
  [ToolName.WorkspaceList]: {},
}

/** The three tools that may wait for the host before settling. */
const TIMED_TOOLS: ReadonlySet<string> = new Set([
  ToolName.SessionSend,
  ToolName.SessionWake,
  ToolName.SessionWait,
])

function allTools(settings = createSettings()): ToolDefinition[] {
  return createTools(serviceContext({}), fixedSettings(settings))
}

function toolNamed(name: string, settings = createSettings()): ToolDefinition {
  const tool = allTools(settings).find((candidate) => candidate.name === name)
  assert.ok(tool !== undefined, `missing tool "${name}"`)
  return tool
}

describe('host-facing tool metadata', () => {
  test('all nineteen tools run independently of the execution host', () => {
    const tools = allTools()

    assert.equal(tools.length, 19)
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      Object.values(ToolName).sort(),
    )
    for (const tool of tools) {
      assert.equal(tool.host, 'independent', `${tool.name}.host`)
    }
  })

  test('only the four pure read tools are declared concurrency-safe', () => {
    const tools = allTools()
    const declared = tools
      .filter((tool) => tool.isConcurrencySafe !== undefined)
      .map((tool) => tool.name)
      .sort()

    assert.deepEqual(declared, [...CONCURRENCY_SAFE_TOOLS].sort())
    for (const tool of tools) {
      if (CONCURRENCY_SAFE_TOOLS.has(tool.name)) {
        assert.equal(
          tool.isConcurrencySafe?.(CONCURRENCY_SAFE_SAMPLES[tool.name] ?? {}),
          true,
          `${tool.name}.isConcurrencySafe`,
        )
      } else {
        assert.equal(
          tool.isConcurrencySafe,
          undefined,
          `${tool.name} must stay exclusive to its batch`,
        )
      }
    }
  })

  test('only the three messaging tools declare a cooperative host timeout', () => {
    const tools = allTools()
    const declared = tools
      .filter((tool) => tool.timeoutMs !== undefined)
      .map((tool) => tool.name)
      .sort()

    assert.deepEqual(declared, [...TIMED_TOOLS].sort())
    for (const tool of tools) {
      if (!TIMED_TOOLS.has(tool.name)) continue
      assert.equal(typeof tool.timeoutMs, 'number', `${tool.name}.timeoutMs`)
      assert.ok(Number.isFinite(tool.timeoutMs), `${tool.name}.timeoutMs must be finite`)
      assert.ok((tool.timeoutMs ?? 0) > 0, `${tool.name}.timeoutMs must be positive`)
    }
    assert.equal(toolNamed(ToolName.SessionSend).timeoutMs, MESSAGING_TOOL_TIMEOUT_MS)
    assert.equal(toolNamed(ToolName.SessionWake).timeoutMs, MESSAGING_TOOL_TIMEOUT_MS)
  })

  test('session_wait host timeout outlasts its own wait window in every config', () => {
    const settingsVariants = [
      createSettings(),
      createSettings({ session_wait: { timeoutMaxMs: MAX_TIMEOUT_MS } }),
    ]

    assert.equal(WAIT_TOOL_TIMEOUT_MS, MAX_TIMEOUT_MS + WAIT_TOOL_TIMEOUT_MARGIN_MS)
    assert.ok(WAIT_TOOL_TIMEOUT_MS > MAX_TIMEOUT_MS)
    for (const settings of settingsVariants) {
      const wait = toolNamed(ToolName.SessionWait, settings)
      assert.equal(wait.timeoutMs, WAIT_TOOL_TIMEOUT_MS)
      assert.ok(
        (wait.timeoutMs ?? 0) > settings.tools[ToolName.SessionWait].timeoutMaxMs,
        'the host deadline must never fire before session_wait keeps its own timeout',
      )
    }
  })
})
