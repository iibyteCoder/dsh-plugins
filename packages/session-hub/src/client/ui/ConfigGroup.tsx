/**
 * One collapsible group of the configuration section.
 *
 * The page has eleven groups (ten tool policies plus the plugin-wide knobs).
 * Each is one bordered card whose header carries everything a collapsed group
 * still needs to be understood: a chevron, the Chinese title, the mono tool id,
 * the "已改 N 项" badge when the draft touches it, the "已停用" tag when its
 * `enabled` leaf reads false, and the one-sentence description. The header
 * stays clickable across that whole text block and tints with the Host's
 * `interactive-bg-hover`; the quiet reset writes the group's section back to
 * the inherited values.
 *
 * The group's body renders inside {@link GroupBoundary}: a `FieldControl` that
 * throws (a shape this page's model did not anticipate) then blanks one group
 * with a line of copy, instead of taking the whole slot entry down with it. That
 * is the failure mode the Host's renderer would otherwise produce — one crashed
 * registration blanks its slot entry — and it would hide ten healthy groups
 * behind one bad field.
 *
 * Every decision that is not markup — which hint text a field shows, whether
 * it is staged, whether the tool reads as disabled — comes from `view-model.ts`
 * so it stays under the type checker and the unit tests; this file only places
 * what those functions return.
 */
import { Component, useId, useState, type ErrorInfo, type ReactElement, type ReactNode } from 'react'
import { pathKey } from '../model/draft.js'
import { FieldControlKind, type FieldDescriptor, type FieldGroup } from '../model/field-model.js'
import { CONFIG_CLASS } from './styles.js'
import {
  CONFIG_COPY,
  changeCount,
  fieldHint,
  groupChangeLabel,
  groupDisabled,
  isFieldStaged,
  stagedValue,
} from './view-model.js'
import { FieldControl } from './FieldControl.tsx'

/** What one group needs from the panel. */
export interface ConfigGroupProps {
  /** The group to render. */
  readonly group: FieldGroup
  /** Staged values keyed by `pathKey`; a missing key means "unchanged". */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether every control refuses input (read-only document, or a save in flight). */
  readonly disabled: boolean
  /** Whether the group starts expanded (the page starts every group collapsed). */
  readonly defaultExpanded: boolean
  /** Report one field's new value. */
  readonly onFieldChange: (path: readonly string[], value: unknown) => void
  /** Reset this group's section to the inherited values. */
  readonly onReset: () => void
}

/** What {@link GroupBoundary} carries. */
interface GroupBoundaryProps {
  /** The group's title, for the crash line and the console message. */
  readonly label: string
  /** The group's controls. */
  readonly children: ReactNode
}

/** What {@link GroupBoundary} tracks. */
interface GroupBoundaryState {
  /** Whether the subtree threw during render. */
  readonly failed: boolean
}

/** What one field row needs. */
interface GroupFieldProps {
  /** The leaf to render. */
  readonly field: FieldDescriptor
  /** Staged values keyed by `pathKey`. */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether the control refuses input. */
  readonly disabled: boolean
  /** Report one field's new value upward. */
  readonly onFieldChange: (path: readonly string[], value: unknown) => void
}

/** Geometry of the inline disclosure chevron (a right-pointing ">" in a 16px box). */
const CHEVRON_PATH = 'M6 3.5 10.5 8 6 12.5'

/** Viewbox edge of the inline SVG chevron. */
const CHEVRON_VIEWBOX = '0 0 16 16'

/**
 * The disclosure chevron.
 *
 * A drawn SVG rather than a text glyph: it inherits the tertiary label
 * colour, stays crisp at any zoom, and is rotated 90° by the stylesheet from
 * its `aria-expanded` parent (so state and icon cannot disagree).
 * @returns the chevron icon.
 */
function ChevronIcon(): ReactElement {
  return (
    <svg
      className={CONFIG_CLASS.chevron}
      viewBox={CHEVRON_VIEWBOX}
      width="14"
      height="14"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={CHEVRON_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Keep one group's render failure inside that group.
 *
 * React has no hook form of an error boundary, so this is the one class component
 * in the plugin. It stays deliberately empty of logic: catch, log with the group
 * name, render one line.
 */
class GroupBoundary extends Component<GroupBoundaryProps, GroupBoundaryState> {
  /**
   * @param props - the group's title and children.
   */
  constructor(props: GroupBoundaryProps) {
    super(props)
    this.state = { failed: false }
  }

  /**
   * @returns the state that renders the crash line.
   */
  static getDerivedStateFromError(): GroupBoundaryState {
    return { failed: true }
  }

  /**
   * @param error - what the subtree threw.
   * @param info - React's component stack.
   */
  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`dsh-session-hub: config group '${this.props.label}' failed to render`, error, info)
  }

  /**
   * @returns the children, or the crash line once they have thrown.
   */
  render(): ReactNode {
    if (this.state.failed) return <p className={CONFIG_CLASS.message}>{CONFIG_COPY.renderFailed}</p>
    return this.props.children
  }
}

/**
 * Render one field row: label, mono code key and hint on the left, control on
 * the right; a string list puts its control on its own line instead.
 * @param props - the leaf and the edit callback.
 * @returns the row.
 */
function GroupField({ field, draft, disabled, onFieldChange }: GroupFieldProps): ReactElement {
  const hint = fieldHint(field)
  const staged = isFieldStaged(field, draft)
  const wide = field.kind === FieldControlKind.StringList
  return (
    <div className={wide ? `${CONFIG_CLASS.field} ${CONFIG_CLASS.fieldWide}` : CONFIG_CLASS.field}>
      <div className={CONFIG_CLASS.fieldInfo}>
        <div className={CONFIG_CLASS.fieldLabelRow}>
          <span className={CONFIG_CLASS.label} title={field.label}>{field.label}</span>
          <code className={CONFIG_CLASS.fieldKey}>{field.key}</code>
          {staged ? <span className={CONFIG_CLASS.changedTag}>{CONFIG_COPY.changed}</span> : null}
        </div>
        {hint === undefined ? null : <p className={CONFIG_CLASS.hint}>{hint}</p>}
      </div>
      <div className={CONFIG_CLASS.control}>
        <FieldControl
          field={field}
          value={stagedValue(field, draft)}
          disabled={disabled}
          onChange={(value) => { onFieldChange(field.path, value) }}
        />
      </div>
    </div>
  )
}

/**
 * Render one group: its always-visible header, and its fields while it is
 * expanded.
 * @param props - the group, the draft, and the two actions.
 * @returns the group card.
 */
export function ConfigGroup(props: ConfigGroupProps): ReactElement {
  const { group, draft, disabled, defaultExpanded, onFieldChange, onReset } = props
  const [expanded, setExpanded] = useState(defaultExpanded)
  const bodyId = useId()
  const changed = changeCount(group.fields, draft)
  const badge = groupChangeLabel(changed)
  const switchedOff = groupDisabled(group, draft)

  return (
    <section className={CONFIG_CLASS.group} aria-label={group.title}>
      <div className={CONFIG_CLASS.groupHeader}>
        <button
          type="button"
          className={CONFIG_CLASS.groupToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => { setExpanded(!expanded) }}
        >
          <ChevronIcon />
          <span className={CONFIG_CLASS.groupHeading}>
            <span className={CONFIG_CLASS.groupTitleRow}>
              <span className={CONFIG_CLASS.groupTitle}>{group.title}</span>
              <code className={CONFIG_CLASS.groupKey}>{group.id}</code>
              {badge === undefined ? null : <span className={CONFIG_CLASS.badge}>{badge}</span>}
              {switchedOff
                ? <span className={CONFIG_CLASS.disabledTag}>{CONFIG_COPY.disabledTag}</span>
                : null}
            </span>
            {group.description === undefined
              ? null
              : <span className={CONFIG_CLASS.groupDescription}>{group.description}</span>}
          </span>
        </button>
        <button
          type="button"
          className={`${CONFIG_CLASS.button} ${CONFIG_CLASS.buttonQuiet}`}
          aria-label={`${CONFIG_COPY.resetGroup} ${group.title}`}
          disabled={disabled || changed === 0}
          onClick={onReset}
        >
          {CONFIG_COPY.resetGroup}
        </button>
      </div>
      {expanded
        ? (
          <div className={CONFIG_CLASS.groupBody} id={bodyId}>
            <GroupBoundary label={group.title}>
              {group.fields.map((field) => (
                <GroupField
                  key={pathKey(field.path)}
                  field={field}
                  draft={draft}
                  disabled={disabled}
                  onFieldChange={onFieldChange}
                />
              ))}
            </GroupBoundary>
          </div>
        )
        : null}
    </section>
  )
}

/**
 * Wrap a subtree in the same isolation {@link ConfigGroup} uses, so the panel can
 * protect the whole form while still showing the header.
 * @param props - the subtree to protect and the label to log.
 * @returns the guarded subtree.
 */
export function ConfigBoundary(props: GroupBoundaryProps): ReactElement {
  return <GroupBoundary label={props.label}>{props.children}</GroupBoundary>
}
