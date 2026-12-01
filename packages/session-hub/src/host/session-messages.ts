/**
 * Turning a host session event into the text and shape a renderer prints.
 *
 * The envelope differs per event kind (`user/message` carries its content
 * directly, `assistant/message` wraps it under `message`) and content is a
 * string, a block array, or neither. Unwrapping lives here once, so
 * `session_get`, `session_wait` and the listing tools summarize the same event
 * identically, and "empty text" stays distinguishable from "tool call only" or
 * "reasoning only".
 */

import { SessionEventKind } from '../shared/enums.js'
import type { SessionEventView } from '../shared/types.js'

/** Text of a message event's content blocks. */
export function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (block): block is { readonly type: 'text'; readonly text: string } =>
        typeof block === 'object' &&
        block !== null &&
        (block as { readonly type?: unknown }).type === 'text' &&
        typeof (block as { readonly text?: unknown }).text === 'string',
    )
    .map((block) => block.text)
    .join('\n')
}

/**
 * The content of one conversation event, unwrapped from its envelope.
 *
 * `user/message` carries its content directly, while `assistant/message` wraps
 * the assistant message under `message`; the log's assistant content is only
 * reachable through that wrapper. The direct form stays supported for events
 * recorded by older plugins. Text and non-text blocks therefore always come
 * from the same array.
 */
function eventMessageContent(event: SessionEventView): unknown {
  return event.data?.message?.content ?? event.data?.content
}

/** Text of one conversation event. */
export function eventMessageText(event: SessionEventView): string {
  return extractMessageText(eventMessageContent(event))
}

/** What one message event says, beyond its (possibly empty) text. */
export interface MessageSummary {
  readonly text: string
  /** Names of the `tool-call` blocks, in the order they appear. */
  readonly toolCalls: readonly string[]
  /** Whether the message carries a `reasoning` block. */
  readonly hasReasoning: boolean
}

/** Names of the message's `tool-call` blocks, skipping malformed or empty names. */
function toolCallNames(content: unknown): readonly string[] {
  if (!Array.isArray(content)) return []
  const names: string[] = []
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    if ((block as { readonly type?: unknown }).type !== 'tool-call') continue
    const name = (block as { readonly name?: unknown }).name
    if (typeof name === 'string' && name !== '') names.push(name)
  }
  return names
}

/** Whether any block of the message is a `reasoning` block. */
function hasReasoningBlock(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.some(
    (block) =>
      typeof block === 'object' &&
      block !== null &&
      (block as { readonly type?: unknown }).type === 'reasoning',
  )
}

/**
 * Summarize one message event: its text plus the block kinds a renderer needs
 * when the text is empty (a pure tool call, or reasoning only).
 */
export function eventMessageSummary(event: SessionEventView): MessageSummary {
  const content = eventMessageContent(event)
  return {
    text: extractMessageText(content),
    toolCalls: toolCallNames(content),
    hasReasoning: hasReasoningBlock(content),
  }
}

/** The last assistant message of a session, or `undefined` when there is none. */
export function lastAssistantEvent(events: readonly unknown[]): SessionEventView | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (
      typeof event === 'object' &&
      event !== null &&
      (event as { readonly type?: unknown }).type === SessionEventKind.AssistantMessage
    ) {
      return event as SessionEventView
    }
  }
  return undefined
}
