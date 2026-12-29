import type { ReactElement } from 'react'
import { CONFIG_CLASS } from './styles.js'
import type { CompanionMood } from './view-model.js'
import { NaiwaArt, type NaiwaPose } from './NaiwaArt.tsx'

const COMPANION_ART: Readonly<Record<CompanionMood, NaiwaPose>> = {
  idle: 'lean',
  dirty: 'reach',
  saving: 'thinking',
  saved: 'laugh',
  locked: 'tilt',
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
      <NaiwaArt key={mood} className={CONFIG_CLASS.companionArt} pose={COMPANION_ART[mood]} />
    </div>
  )
}
