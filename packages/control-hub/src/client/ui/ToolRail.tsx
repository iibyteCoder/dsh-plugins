/**
 * The console's left pane: the nineteen tools split into their two sections
 * (ten session tools, nine workspace tools), each row with its `enabled`
 * switch, and the plugin-wide group pinned to a footer.
 *
 * The rail is its own component because it answers a different question from
 * the panel: "which tools exist, which are on, which are being edited". It
 * reads the draft for what the switch shows (staged value first, in-effect
 * value otherwise — the same rule the rest of the page uses), and reports
 * intent upward: select a group, flip one `enabled` leaf, bulk-stage all of
 * them. It never touches the draft itself.
 *
 * The footer is pinned by construction: the rail is a column whose middle
 * (`rail-list`) takes the remaining height and scrolls, so a short viewport
 * scrolls the tools while the plugin-wide group stays reachable. Inside that
 * list the rows are grouped into two headed segments (「会话工具」/
 * 「工作区工具」) by `toolSections()` — the rail only places what the view model
 * returns, it does not classify tools itself. The tools are single-line rows
 * (icon tile + title + change badge + switch); the mono tool id is the row's
 * tooltip here and stays visible in the panel header.
 */
import type { ReactElement } from 'react'
import { GLOBAL_GROUP_ID, type FieldGroup } from '../model/field-model.js'
import { Switch } from './Switch.tsx'
import { GroupIcon } from './GroupIcon.tsx'
import { CONFIG_CLASS } from './styles.js'
import {
  CONFIG_COPY,
  changeCount,
  configStats,
  enabledFieldOf,
  groupDisabled,
  isToolGroup,
  toolSections,
} from './view-model.js'

/** Edge length of a rail row's icon tile glyph. */
const RAIL_ICON_SIZE = 16

/** What the rail needs from the page. */
export interface ToolRailProps {
  /** The groups the page renders: the nineteen tools plus (maybe) the plugin-wide group. */
  readonly groups: readonly FieldGroup[]
  /** The id of the group whose detail panel is on the right. */
  readonly selectedId: string
  /** Staged values keyed by `pathKey`. */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether the switches and the bulk actions refuse input (read-only, or a save in flight). */
  readonly disabled: boolean
  /** Show one group's detail panel. */
  readonly onSelect: (id: string) => void
  /** Stage one tool's `enabled` leaf. */
  readonly onEnabledChange: (path: readonly string[], enabled: boolean) => void
  /** Stage `enabled` for every tool at once. */
  readonly onSetAllEnabled: (enabled: boolean) => void
}

/** What one rail row needs. */
interface RailItemProps {
  /** The group this row shows. */
  readonly group: FieldGroup
  /** Staged values keyed by `pathKey`. */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether this row's group is the one in the detail panel. */
  readonly selected: boolean
  /** Whether the switch refuses input. */
  readonly disabled: boolean
  /** Show this group's detail panel. */
  readonly onSelect: (id: string) => void
  /** Stage this tool's `enabled` leaf. */
  readonly onEnabledChange: (path: readonly string[], enabled: boolean) => void
}

/**
 * Render one rail row: the select button (icon tile, title, change badge, and
 * for the plugin-wide group its "全局" tag) plus, for a tool, its switch.
 *
 * Select and switch are sibling buttons, not nested ones: switching a tool must
 * not also move the panel to that tool.
 *
 * @param props - the group, the draft and the two callbacks.
 * @returns the rail row.
 */
function RailItem(props: RailItemProps): ReactElement {
  const { group, draft, selected, disabled, onSelect, onEnabledChange } = props
  const changed = changeCount(group.fields, draft)
  const enabledField = enabledFieldOf(group)
  const on = !groupDisabled(group, draft)
  const isGlobal = group.id === GLOBAL_GROUP_ID
  const activeClass = selected ? ` ${CONFIG_CLASS.railItemActive}` : ''
  const offClass = enabledField !== undefined && !on ? ` ${CONFIG_CLASS.railItemOff}` : ''

  return (
    <div className={`${CONFIG_CLASS.railItem}${activeClass}${offClass}`}>
      <button
        type="button"
        className={CONFIG_CLASS.railSelect}
        aria-current={selected ? 'true' : undefined}
        title={group.id}
        onClick={() => { onSelect(group.id) }}
      >
        <span className={CONFIG_CLASS.railIcon}>
          <GroupIcon groupId={group.id} size={RAIL_ICON_SIZE} />
        </span>
        <span className={CONFIG_CLASS.railTitle}>{group.title}</span>
        {changed === 0 ? null : <span className={CONFIG_CLASS.railBadge}>{changed}</span>}
        {isGlobal ? <span className={CONFIG_CLASS.railGlobalTag}>{CONFIG_COPY.globalTag}</span> : null}
      </button>
      {enabledField === undefined
        ? null
        : (
          <Switch
            checked={on}
            label={`${CONFIG_COPY.enableVerb} ${group.title}`}
            disabled={disabled}
            onChange={(next) => { onEnabledChange(enabledField.path, next) }}
          />
        )}
    </div>
  )
}

/**
 * Render the rail: heading with the bulk actions, the scrolling tool list and
 * the pinned plugin-wide footer.
 * @param props - the groups, the selection, the draft and the callbacks.
 * @returns the rail.
 */
export function ToolRail(props: ToolRailProps): ReactElement {
  const { groups, selectedId, draft, disabled, onSelect, onEnabledChange, onSetAllEnabled } = props
  const sections = toolSections(groups)
  const globalGroup = groups.find((group) => !isToolGroup(group))
  const stats = configStats(groups, draft)

  return (
    <nav className={CONFIG_CLASS.rail} aria-label={CONFIG_COPY.railLabel}>
      <div className={CONFIG_CLASS.railLabel}>
        <span>{CONFIG_COPY.railLabel}</span>
        <span>
          <button
            type="button"
            className={CONFIG_CLASS.railBulk}
            disabled={disabled || stats.enabled === stats.tools}
            onClick={() => { onSetAllEnabled(true) }}
          >
            {CONFIG_COPY.enableAll}
          </button>
          <button
            type="button"
            className={CONFIG_CLASS.railBulk}
            disabled={disabled || stats.enabled === 0}
            onClick={() => { onSetAllEnabled(false) }}
          >
            {CONFIG_COPY.disableAll}
          </button>
        </span>
      </div>
      <div className={CONFIG_CLASS.railList}>
        {sections.map((view) => (
          <div
            key={view.section}
            className={CONFIG_CLASS.railSection}
            role="group"
            aria-label={view.title}
          >
            <div className={CONFIG_CLASS.railSectionTitle}>{view.title}</div>
            {view.groups.map((group) => (
              <RailItem
                key={group.id}
                group={group}
                draft={draft}
                selected={group.id === selectedId}
                disabled={disabled}
                onSelect={onSelect}
                onEnabledChange={onEnabledChange}
              />
            ))}
          </div>
        ))}
      </div>
      {globalGroup === undefined
        ? null
        : (
          <div className={CONFIG_CLASS.railFoot}>
            <RailItem
              group={globalGroup}
              draft={draft}
              selected={globalGroup.id === selectedId}
              disabled={disabled}
              onSelect={onSelect}
              onEnabledChange={onEnabledChange}
            />
          </div>
        )}
    </nav>
  )
}
