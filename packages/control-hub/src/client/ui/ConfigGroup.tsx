/**
 * The detail panel of one configuration group — the right pane of the console.
 *
 * It renders the accent icon tile, Chinese title, mono tool id, a change badge
 * and a disabled tag, the description, a "reset this group" action, the
 * disabled-tool note when the tool is switched off, and the field rows.
 *
 * The tool's `enabled` leaf is not rendered here: its single control is the
 * switch on the rail, so `detailFieldsOf` leaves it out. The panel header is
 * fixed; only the field list scrolls (inside the console's fixed height).
 *
 * Each field row is a label row (Chinese label · mono code key · optional
 * "已改" tag), a hint (what the field does plus its default and, for numbers,
 * its range) and the control aligned to the right. A string-list field puts its
 * editor on its own line because the rows are too wide for the control column.
 *
 * The field list renders inside {@link GroupBoundary}: a `FieldControl` that
 * throws (a shape this page's model did not anticipate) then blanks one group
 * with a line of copy, instead of taking the whole slot entry down with it.
 * That is the failure mode the Host's renderer would otherwise produce — one
 * crashed registration blanks its slot entry — and it would hide the other
 * healthy groups behind one bad field.
 */
import { Component, type ErrorInfo, type ReactElement, type ReactNode } from 'react'
import { pathKey } from '../model/draft.js'
import { FieldControlKind, type FieldDescriptor, type FieldGroup } from '../model/field-model.js'
import { CONFIG_CLASS } from './styles.js'
import {
  type CompanionMood,
  CONFIG_COPY,
  changeCount,
  detailFieldsOf,
  fieldHint,
  groupChangeLabel,
  groupDisabled,
  isFieldStaged,
  stagedValue,
} from './view-model.js'
import { FieldControl } from './FieldControl.tsx'
import { GroupIcon } from './GroupIcon.tsx'
import { NaiwaCompanion } from './NaiwaCompanion.tsx'

/** Edge length of the panel header's icon tile glyph. */
const PANEL_ICON_SIZE = 21

/** What one group panel needs from the page. */
export interface ConfigGroupProps {
  /** The group to render. */
  readonly group: FieldGroup
  /** Staged values keyed by `pathKey`; a missing key means "unchanged". */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether every control refuses input (read-only document, or a save in flight). */
  readonly disabled: boolean
  /** Report one field's new value. */
  readonly onFieldChange: (path: readonly string[], value: unknown) => void
  /** Reset this group's section to the inherited values. */
  readonly onReset: () => void
  /** The decorative companion pose for the current form state. */
  readonly companion: CompanionMood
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
 * React has no hook form of an error boundary, so this is the one class
 * component in the plugin. It stays deliberately empty of logic: catch, log with
 * the group name, render one line.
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
    console.error(`dsh-control-hub: config group '${this.props.label}' failed to render`, error, info)
  }

  /**
   * @returns the children, or the crash line once they have thrown.
   */
  render(): ReactNode {
    if (this.state.failed) return <p className={CONFIG_CLASS.message}>{CONFIG_COPY.renderFailed}</p>
    return this.props.children
  }
}

/** What one field row needs. */
interface GroupFieldProps {
  /** The leaf to render. */
  readonly field: FieldDescriptor
  /** Staged values keyed by `pathKey`. */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether the control refuses input. */
  readonly disabled: boolean
  /** Report the value the control reported. */
  readonly onFieldChange: (path: readonly string[], value: unknown) => void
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
          {staged ? <span className={CONFIG_CLASS.tag}>{CONFIG_COPY.changed}</span> : null}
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
 * Render one group's detail panel, including its decorative state companion.
 * @param props - the group, the draft, the two actions and the companion mood.
 * @returns the panel card.
 */
export function ConfigGroup(props: ConfigGroupProps): ReactElement {
  const { group, draft, disabled, onFieldChange, onReset, companion } = props
  const changed = changeCount(group.fields, draft)
  const badge = groupChangeLabel(changed)
  const switchedOff = groupDisabled(group, draft)
  const fields = detailFieldsOf(group)

  return (
    <section className={CONFIG_CLASS.panel} aria-label={group.title}>
      <header className={CONFIG_CLASS.panelHead}>
        <span className={CONFIG_CLASS.panelIcon}>
          <GroupIcon groupId={group.id} size={PANEL_ICON_SIZE} />
        </span>
        <div className={CONFIG_CLASS.panelHeading}>
          <div className={CONFIG_CLASS.panelTitleRow}>
            <h4 className={CONFIG_CLASS.panelTitle}>{group.title}</h4>
            <code className={CONFIG_CLASS.code}>{group.id}</code>
            {badge === undefined ? null : <span className={CONFIG_CLASS.badge}>{badge}</span>}
            {switchedOff
              ? <span className={`${CONFIG_CLASS.tag} ${CONFIG_CLASS.tagMuted}`}>{CONFIG_COPY.disabledTag}</span>
              : null}
          </div>
          {group.description === undefined
            ? null
            : <p className={CONFIG_CLASS.panelDesc}>{group.description}</p>}
        </div>
        <button
          type="button"
          className={`${CONFIG_CLASS.button} ${CONFIG_CLASS.buttonQuiet}`}
          aria-label={`${CONFIG_COPY.resetGroup} ${group.title}`}
          disabled={disabled || changed === 0}
          onClick={onReset}
        >
          {CONFIG_COPY.resetGroup}
        </button>
      </header>
      {switchedOff
        ? <p className={CONFIG_CLASS.disabledNote}>{CONFIG_COPY.disabledNotice}</p>
        : null}
      <GroupBoundary label={group.title}>
        <div className={CONFIG_CLASS.fieldsWrap}>
          <div className={CONFIG_CLASS.fields}>
            {fields.map((field) => (
              <GroupField
                key={pathKey(field.path)}
                field={field}
                draft={draft}
                disabled={disabled}
                onFieldChange={onFieldChange}
              />
            ))}
          </div>
        </div>
      </GroupBoundary>
      <NaiwaCompanion mood={companion} />
    </section>
  )
}

/**
 * Wrap a subtree in the same isolation {@link ConfigGroup} uses, so the page can
 * protect the whole body while still showing the header.
 * @param props - the subtree to protect and the label to log.
 * @returns the guarded subtree.
 */
export function ConfigBoundary(props: GroupBoundaryProps): ReactElement {
  return <GroupBoundary label={props.label}>{props.children}</GroupBoundary>
}
