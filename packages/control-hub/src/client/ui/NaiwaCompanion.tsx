/**
 * The Naiwa companion in the group panel's footer.
 *
 * It is a decorative reflection of the form state, not a second status label:
 * an idle form shows the bubble-tea pose, staged edits switch to the curious
 * face, a save in flight shows the thinking pose, a successful save hops once
 * with a check bubble and a burst of stars, and a read-only form stands at
 * attention. The hint bubble uses punctuation only and the whole block is
 * hidden from assistive tech, so the page's copy and accessibility tree stay
 * exactly as they were.
 *
 * Each mood is also an animation state; the image is keyed by the mood so a
 * pose change replays its small entrance motion. The stylesheet turns all of
 * these animations off under `prefers-reduced-motion`.
 */
import type { ReactElement } from 'react'
import { CONFIG_CLASS } from './styles.js'
import type { CompanionMood } from './view-model.js'
import naiwaBoba from '../../../assets/naiwa/boba.webp'
import naiwaCurious from '../../../assets/naiwa/curious.webp'
import naiwaLaugh from '../../../assets/naiwa/laugh.webp'
import naiwaStanding from '../../../assets/naiwa/standing.webp'
import naiwaThinking from '../../../assets/naiwa/thinking.webp'

/** The artwork displayed for each form state. */
const COMPANION_ART: Readonly<Record<CompanionMood, string>> = {
  idle: naiwaBoba,
  dirty: naiwaCurious,
  saving: naiwaThinking,
  saved: naiwaLaugh,
  locked: naiwaStanding,
}

/** Punctuation for the tiny thought bubble; idle and locked show none. */
const COMPANION_HINT: Partial<Readonly<Record<CompanionMood, string>>> = {
  dirty: '!',
  saving: '…',
  saved: '✓',
}

/** What {@link NaiwaCompanion} needs. */
export interface NaiwaCompanionProps {
  /** The pose picked from the current form state. */
  readonly mood: CompanionMood
}

/**
 * Render the decorative companion for one form mood.
 * @param props - the mood to depict.
 * @returns the artwork, stars and optional hint bubble.
 */
export function NaiwaCompanion({ mood }: NaiwaCompanionProps): ReactElement {
  const hint = COMPANION_HINT[mood]
  return (
    <div className={CONFIG_CLASS.companion} aria-hidden="true" data-mood={mood}>
      <span className={CONFIG_CLASS.companionSun} />
      <span className={CONFIG_CLASS.companionStars}>
        <span />
        <span />
        <span />
        <span />
      </span>
      {hint === undefined
        ? null
        : <span className={CONFIG_CLASS.companionBubble}>{hint}</span>}
      <img
        key={mood}
        className={CONFIG_CLASS.companionArt}
        src={COMPANION_ART[mood]}
        alt=""
        draggable={false}
      />
    </div>
  )
}
