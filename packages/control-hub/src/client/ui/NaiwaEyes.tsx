/**
 * The wide green eyes that make Naiwa recognisable, drawn in CSS rather than
 * cropped out of another sticker. They can replace a full figure in places
 * where a whole mascot would be too heavy: the head peeking over the console
 * and the silhouette behind the hero poster.
 *
 * The component is decorative on its own (aria-hidden with no text) and its
 * eye circles carry the blink animation. Parent states such as `data-mood` can
 * steer the irises or turn them into happy arcs; the stylesheet disables every
 * such animation under `prefers-reduced-motion`.
 */
import type { ReactElement } from 'react'
import { CONFIG_CLASS } from './styles.js'

/**
 * Render one pair of Naiwa eyes.
 * @returns the decorative eye pair.
 */
export function NaiwaEyes(): ReactElement {
  return (
    <span className={CONFIG_CLASS.naiwaEyes} aria-hidden="true">
      <span className={CONFIG_CLASS.naiwaEye}>
        <span className={CONFIG_CLASS.naiwaEyeIris} />
      </span>
      <span className={CONFIG_CLASS.naiwaEye}>
        <span className={CONFIG_CLASS.naiwaEyeIris} />
      </span>
    </span>
  )
}
