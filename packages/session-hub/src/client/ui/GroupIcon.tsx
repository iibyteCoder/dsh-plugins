/**
 * The inline-SVG icon of one configuration group.
 *
 * A browser half may not load another plugin's icon package as a module, and
 * an icon font is not available either, so the eleven tool glyphs are drawn
 * here as plain 24×24 stroke paths. They are decorative: the button carries the
 * group title as its accessible name, so the svg is hidden from assistive
 * technology.
 *
 * Unknown group ids (a tool added to the schema before this file) fall back to
 * a neutral plus-in-a-circle so a group never renders without an icon.
 */
import type { ReactElement, ReactNode } from 'react'

/** The path markup of one glyph, drawn in a 24×24 view box. */
const ICON_SHAPES: Readonly<Record<string, ReactNode>> = {
  /** Rows of a list. */
  session_list: (
    <>
      <path d="M8 6h12M8 12h12M8 18h12" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </>
  ),
  /** An eye. */
  session_get: (
    <>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  /** A magnifier. */
  session_search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  /** A plus in a circle. */
  session_create: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  /** A pencil. */
  session_update: (
    <>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <path d="m13.5 6.5 3 3" />
    </>
  ),
  /** An archive box. */
  session_close: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
      <path d="M5.5 8.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8.5" />
      <path d="M10 12h4" />
    </>
  ),
  /** A restore arrow. */
  session_open: (
    <>
      <path d="M4 4v5h5" />
      <path d="M5.5 9A8 8 0 1 1 4 14" />
    </>
  ),
  /** A paper plane. */
  session_send: (
    <>
      <path d="m21 3-9.5 9.5" />
      <path d="M21 3 14.5 21l-3-7.5L4 10.5z" />
    </>
  ),
  /** A bell. */
  session_wake: (
    <>
      <path d="M12 3v2M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </>
  ),
  /** A clock. */
  session_wait: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  /** Three sliders for the plugin-wide knobs. */
  general: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10M4 12h4M12 12h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
      <circle cx="10" cy="12" r="2" />
    </>
  ),
}

/** The glyph used for a group id this file has no icon for. */
const FALLBACK_SHAPE: ReactNode = (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 8v8M8 12h8" />
  </>
)

/** What {@link GroupIcon} needs. */
export interface GroupIconProps {
  /** The group id: a tool name, or the plugin-wide group's id. */
  readonly groupId: string
  /** Edge length in px. */
  readonly size: number
}

/**
 * Render one group's glyph.
 * @param props - the group id and the icon's edge length.
 * @returns the inline svg.
 */
export function GroupIcon(props: GroupIconProps): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_SHAPES[props.groupId] ?? FALLBACK_SHAPE}
    </svg>
  )
}
