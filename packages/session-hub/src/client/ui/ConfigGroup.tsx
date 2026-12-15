/**
 * One collapsible group of the configuration section.
 *
 * The page has eleven groups (ten tool policies plus the plugin-wide knobs) and
 * 187 leaves, so a group is collapsed by default and its header carries the two
 * facts that make a collapsed section readable: the title, and how many of its
 * fields the draft changes. The header's reset writes that group's section back
 * to the inherited values.
 *
 * The group's body renders inside {@link GroupBoundary}: a `FieldControl` that
 * throws (a shape this page's model did not anticipate) then blanks one group
 * with a line of copy, instead of taking the whole slot entry down with it. That
 * is the failure mode the Host's renderer would otherwise produce — one crashed
 * registration blanks its slot entry — and it would hide ten healthy groups
 * behind one bad field.
 */
import { Component, useState, type ErrorInfo, type ReactElement, type ReactNode } from 'react'
import { pathKey } from '../model/draft.js'
import { FieldControlKind, type FieldGroup } from '../model/field-model.js'
import { CONFIG_CLASS } from './styles.js'
import {
  CONFIG_COPY,
  changeCount,
  groupChangeLabel,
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
 * Render one group: its header, and its fields while it is expanded.
 * @param props - the group, the draft, and the two actions.
 * @returns the group.
 */
export function ConfigGroup(props: ConfigGroupProps): ReactElement {
  const { group, draft, disabled, defaultExpanded, onFieldChange, onReset } = props
  const [expanded, setExpanded] = useState(defaultExpanded)
  const changed = changeCount(group.fields, draft)
  const badge = groupChangeLabel(changed)

  return (
    <section className={CONFIG_CLASS.group}>
      <div className={CONFIG_CLASS.groupHeader}>
        <button
          type="button"
          className={CONFIG_CLASS.groupToggle}
          aria-expanded={expanded}
          onClick={() => { setExpanded(!expanded) }}
        >
          <span className={CONFIG_CLASS.chevron} aria-hidden="true">▶</span>
          <span className={CONFIG_CLASS.groupTitle}>{group.title}</span>
          {badge === undefined ? null : <span className={CONFIG_CLASS.badge}>{badge}</span>}
        </button>
        <button
          type="button"
          className={`${CONFIG_CLASS.button} ${CONFIG_CLASS.buttonQuiet}`}
          disabled={disabled || changed === 0}
          onClick={onReset}
        >
          {CONFIG_COPY.resetGroup}
        </button>
      </div>
      {expanded
        ? (
          <div className={CONFIG_CLASS.groupBody}>
            <GroupBoundary label={group.title}>
              {group.fields.map((field) => (
                <div
                  className={field.kind === FieldControlKind.StringList
                    ? `${CONFIG_CLASS.field} ${CONFIG_CLASS.fieldWide}`
                    : CONFIG_CLASS.field}
                  key={pathKey(field.path)}
                >
                  <div className={CONFIG_CLASS.fieldHead}>
                    <span className={CONFIG_CLASS.label} title={field.label}>{field.label}</span>
                    <div className={CONFIG_CLASS.control}>
                      <FieldControl
                        field={field}
                        value={stagedValue(field, draft)}
                        disabled={disabled}
                        onChange={(value) => { onFieldChange(field.path, value) }}
                      />
                    </div>
                  </div>
                  {field.description === undefined
                    ? null
                    : <p className={CONFIG_CLASS.hint}>{field.description}</p>}
                </div>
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
