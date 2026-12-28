/**
 * Naiwa peeking over the console card's top edge.
 *
 * Only the top of the head, the eyes and the little fingers gripping the edge
 * are drawn: the card is the window and hides the rest. The head sits below
 * the card in the stacking order while the fingers sit above it, so the
 * character is genuinely holding onto the interface rather than pasted onto
 * it. Mood selectors on the wrapping console frame move the eyes and hands;
 * the whole layer is aria-hidden and adds no copy.
 */
import type { ReactElement } from 'react'
import { NaiwaEyes } from './NaiwaEyes.tsx'
import { CONFIG_CLASS } from './styles.js'

/**
 * One set of stubby fingers curled over an edge.
 * @returns the decorative hand artwork.
 */
function GrippingHand(): ReactElement {
  return (
    <svg viewBox="0 0 34 24" focusable="false" aria-hidden="true">
      <g fill="currentColor">
        <rect x="0" y="0" width="34" height="10" rx="5" />
        <rect x="2" y="4" width="6.4" height="19" rx="3.2" />
        <rect x="9.4" y="3" width="6.4" height="21" rx="3.2" opacity="0.94" />
        <rect x="16.8" y="4" width="6.4" height="20" rx="3.2" />
        <rect x="24.2" y="7" width="7" height="17" rx="3.5" opacity="0.9" />
      </g>
      <path
        d="M6 5.5h22"
        fill="none"
        stroke="rgba(255, 255, 255, 0.18)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * Render the peeking head and the two gripping hands.
 * @returns the decorative layer that sits over the console frame.
 */
export function NaiwaPeek(): ReactElement {
  return (
    <div className={CONFIG_CLASS.consolePeek} aria-hidden="true">
      <span className={CONFIG_CLASS.consolePeekHead}>
        <NaiwaEyes />
      </span>
      <span className={CONFIG_CLASS.consolePeekHands}>
        <span className={CONFIG_CLASS.consolePeekHand}><GrippingHand /></span>
        <span className={CONFIG_CLASS.consolePeekHand}><GrippingHand /></span>
      </span>
    </div>
  )
}
