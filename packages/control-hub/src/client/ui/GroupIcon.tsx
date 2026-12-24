/**
 * The inline-SVG icon of one configuration group.
 *
 * A browser half may not load another plugin's icon package as a module, and
 * an icon font is not available either, so the nineteen tool glyphs are drawn
 * here as plain 24×24 stroke paths. They are decorative: the button carries the
 * group title as its accessible name, so the svg is hidden from assistive
 * technology.
 *
 * The glyph table is keyed by `ToolName` (plus the plugin-wide group's id), so
 * a new tool fails the type check until an icon is added for it. Unknown group
 * ids (a tool added to a schema before this file) fall back to a neutral
 * plus-in-a-circle so a group never renders without an icon.
 */
import type { ReactElement, ReactNode } from 'react'
import { ToolName } from '../../shared/enums.js'
import { GLOBAL_GROUP_ID } from '../model/field-copy.js'

/** The path markup of one glyph, drawn in a 24×24 view box. */
const TOOL_ICON_SHAPES: Readonly<Record<ToolName, ReactNode>> = {
  /** Rows of a list. */
  [ToolName.SessionList]: (
    <>
      <path d="M8 6h12M8 12h12M8 18h12" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </>
  ),
  /** An eye. */
  [ToolName.SessionGet]: (
    <>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  /** A magnifier. */
  [ToolName.SessionSearch]: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  /** A plus in a circle. */
  [ToolName.SessionCreate]: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  /** A pencil. */
  [ToolName.SessionUpdate]: (
    <>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <path d="m13.5 6.5 3 3" />
    </>
  ),
  /** An archive box. */
  [ToolName.SessionClose]: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
      <path d="M5.5 8.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8.5" />
      <path d="M10 12h4" />
    </>
  ),
  /** A restore arrow. */
  [ToolName.SessionOpen]: (
    <>
      <path d="M4 4v5h5" />
      <path d="M5.5 9A8 8 0 1 1 4 14" />
    </>
  ),
  /** A paper plane. */
  [ToolName.SessionSend]: (
    <>
      <path d="m21 3-9.5 9.5" />
      <path d="M21 3 14.5 21l-3-7.5L4 10.5z" />
    </>
  ),
  /** A bell. */
  [ToolName.SessionWake]: (
    <>
      <path d="M12 3v2M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </>
  ),
  /** A clock. */
  [ToolName.SessionWait]: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  /** A folder with rows: the workspace list. */
  [ToolName.WorkspaceList]: (
    <>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h3.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z" />
      <path d="M7.5 11.5h9M7.5 14.5h6" />
    </>
  ),
  /** A folder with a plus: register a directory. */
  [ToolName.WorkspaceCreate]: (
    <>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h3.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </>
  ),
  /** A folder with a pencil: rename a workspace. */
  [ToolName.WorkspaceRename]: (
    <>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h3.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v1" />
      <path d="M3.5 7.5V17A1.5 1.5 0 0 0 5 18.5h6" />
      <path d="m13.5 17.5 5.5-5.5a1.9 1.9 0 0 1 2.7 2.7l-5.5 5.5-3.2.8z" />
    </>
  ),
  /** Up and down arrows: reorder a workspace. */
  [ToolName.WorkspaceMove]: (
    <>
      <path d="M8 20V4M8 4 5 7M8 4l3 3" />
      <path d="M16 4v16M16 20l-3-3M16 20l3-3" />
    </>
  ),
  /** A trash bin: delete a workspace registration. */
  [ToolName.WorkspaceDelete]: (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7" />
      <path d="M6.5 7l.9 12.5h9.2L17.5 7" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  /** List rows with an up/down arrow: reorder sessions within a workspace. */
  [ToolName.WorkspaceMoveSession]: (
    <>
      <path d="M4 7h8M4 12h8M4 17h8" />
      <path d="M18 20V4M18 4l-2.5 2.5M18 4l2.5 2.5M18 20l-2.5-2.5M18 20l2.5-2.5" />
    </>
  ),
  /** A pushpin: pin a session. */
  [ToolName.WorkspacePinSession]: (
    <>
      <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z" />
      <path d="M12 14v6" />
    </>
  ),
  /** A pushpin with a slash: unpin a session. */
  [ToolName.WorkspaceUnpinSession]: (
    <>
      <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z" />
      <path d="M12 14v6" />
      <path d="m4 4 16 16" />
    </>
  ),
  /** An archive box with a down arrow: archive a workspace's sessions. */
  [ToolName.WorkspaceArchiveSessions]: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
      <path d="M5.5 8.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8.5" />
      <path d="M12 11.5v5M9.5 14l2.5 2.5 2.5-2.5" />
    </>
  ),
}

/** Three sliders for the plugin-wide knobs. */
const GLOBAL_SHAPE: ReactNode = (
  <>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10M4 12h4M12 12h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="8" cy="17" r="2" />
    <circle cx="10" cy="12" r="2" />
  </>
)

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
 * Pick the glyph for one group id.
 * @param groupId - a tool name or the plugin-wide group's id.
 * @returns the glyph markup; the neutral fallback for an unknown id.
 */
function iconShapeOf(groupId: string): ReactNode {
  if (groupId === GLOBAL_GROUP_ID) return GLOBAL_SHAPE
  if (!Object.hasOwn(TOOL_ICON_SHAPES, groupId)) return FALLBACK_SHAPE
  return TOOL_ICON_SHAPES[groupId as ToolName] ?? FALLBACK_SHAPE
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
      {iconShapeOf(props.groupId)}
    </svg>
  )
}
