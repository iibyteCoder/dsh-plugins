/**
 * The section's toggle switch.
 *
 * One component for both places a boolean leaf is flipped: a tool's `enabled`
 * leaf in the rail, and any other boolean leaf in a field row. Keeping it in
 * one place stops the ARIA contract (`role="switch"` + `aria-checked`), the
 * thumb travel and the disabled behaviour from drifting between the two.
 */
import type { ReactElement } from 'react'
import { NaiwaArt } from './NaiwaArt.tsx'
import { CONFIG_CLASS } from './styles.js'

/** What one switch needs. */
export interface SwitchProps {
  /** Whether the switch reads as on. */
  readonly checked: boolean
  /** The switch's accessible name. */
  readonly label: string
  /** Whether the switch refuses input (read-only document, or a save in flight). */
  readonly disabled: boolean
  /** Report the state the user asked for. */
  readonly onChange: (checked: boolean) => void
}

/**
 * Render the switch.
 * @param props - the state, the accessible name and the change callback.
 * @returns the switch button.
 */
export function Switch({ checked, label, disabled, onChange }: SwitchProps): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={CONFIG_CLASS.switch}
      onClick={() => { onChange(!checked) }}
    >
      <span className={CONFIG_CLASS.thumb}>
        <NaiwaArt className={CONFIG_CLASS.iris} pose="iris" />
      </span>
    </button>
  )
}
