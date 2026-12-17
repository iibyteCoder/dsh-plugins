/**
 * One config field's control, dispatched on the kind the schema implies.
 *
 * Five controls cover the whole schema: a toggle for booleans, a select for
 * closed value sets, a number input for bounded numbers, a text input for
 * strings, and a row editor for string lists. Markup and proportions are copied
 * from the Host's own settings fields (`SettingsValueField`, `Switch`) — copied,
 * not imported, because a browser half may not load another plugin's package as
 * a module: 34px inputs with a hairline border, the 36×20 switch and its 16px
 * thumb, and the 13px text those fields use.
 *
 * Every control is controlled and reports upward only: the panel owns the draft
 * and the save, so a control never writes. An unparseable number reports nothing
 * instead of a guess, which keeps a half-typed value out of the save plan.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { FieldControlKind, type FieldDescriptor } from '../model/field-model.js'
import { CONFIG_CLASS } from './styles.js'
import {
  CONFIG_COPY,
  listAppended,
  listRows,
  listWith,
  listWithout,
  numericText,
  numericValue,
  selectValue,
  textValue,
  toggleValue,
} from './view-model.js'

/** What one field's control needs. */
export interface FieldControlProps {
  /** The leaf being edited; its kind picks the control. */
  readonly field: FieldDescriptor
  /** The value to show: the staged value when there is one, else the value in effect. */
  readonly value: unknown
  /** Whether the control refuses input (read-only document, or a save in flight). */
  readonly disabled: boolean
  /** Report the value the user picked. */
  readonly onChange: (value: unknown) => void
}

/**
 * Render one field's control.
 * @param props - the field, its value, and the edit callback.
 * @returns the control for that field's kind.
 */
export function FieldControl(props: FieldControlProps): ReactElement {
  const kind = props.field.kind
  if (kind === FieldControlKind.Toggle) return <ToggleControl {...props} />
  if (kind === FieldControlKind.Select) return <SelectControl {...props} />
  if (kind === FieldControlKind.Number) return <NumberControl {...props} />
  if (kind === FieldControlKind.StringList) return <StringListControl {...props} />
  return <TextControl {...props} />
}

/**
 * A two-state switch, keyed off `aria-checked` so the visual state and the state
 * assistive technology reads cannot disagree.
 * @param props - the boolean field.
 * @returns the switch.
 */
function ToggleControl({ field, value, disabled, onChange }: FieldControlProps): ReactElement {
  const checked = toggleValue(value)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={field.label}
      disabled={disabled}
      className={CONFIG_CLASS.switch}
      onClick={() => { onChange(!checked) }}
    >
      <span className={CONFIG_CLASS.thumb} />
    </button>
  )
}

/**
 * A closed value set as a select. The chosen option's own value is reported, so
 * a numeric value set stays numeric on the wire.
 * @param props - the select field.
 * @returns the select.
 */
function SelectControl({ field, value, disabled, onChange }: FieldControlProps): ReactElement {
  const options = field.options ?? []
  return (
    <select
      className={`${CONFIG_CLASS.input} ${CONFIG_CLASS.inputSelect}`}
      aria-label={field.label}
      disabled={disabled}
      value={textValue(value)}
      onChange={(event) => { onChange(selectValue(field, event.target.value)) }}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>{option.label}</option>
      ))}
    </select>
  )
}

/**
 * A string input. Text has no intermediate state worth keeping local, so the
 * stored value is the input's value.
 * @param props - the text field.
 * @returns the input.
 */
function TextControl({ field, value, disabled, onChange }: FieldControlProps): ReactElement {
  return (
    <input
      type="text"
      className={`${CONFIG_CLASS.input} ${CONFIG_CLASS.inputText}`}
      aria-label={field.label}
      disabled={disabled}
      value={textValue(value)}
      onChange={(event) => { onChange(event.target.value) }}
    />
  )
}

/**
 * A bounded number input.
 *
 * The text is local while the user types: a number input's own value cannot hold
 * `3.` or `-`, so echoing the parsed number straight back would fight the
 * keyboard. The local text is re-synced whenever the stored value changes for a
 * reason other than this control's own edit (a save, a reset, a reload), which is
 * what {@link NumberControl}'s ref tracks.
 * @param props - the number field.
 * @returns the input.
 */
function NumberControl({ field, value, disabled, onChange }: FieldControlProps): ReactElement {
  const stored = numericText(value)
  const [text, setText] = useState(() => numericText(value))
  const emitted = useRef<unknown>(undefined)

  useEffect(() => {
    if (numericText(emitted.current) === stored) return
    emitted.current = undefined
    setText(stored)
  }, [stored])

  return (
    <input
      type="number"
      className={`${CONFIG_CLASS.input} ${CONFIG_CLASS.inputNumber}`}
      aria-label={field.label}
      disabled={disabled}
      value={text}
      {...field.min === undefined ? {} : { min: field.min }}
      {...field.max === undefined ? {} : { max: field.max }}
      onChange={(event) => {
        const typed = event.target.value
        setText(typed)
        const parsed = numericValue(typed)
        if (parsed === undefined) return
        emitted.current = parsed
        onChange(parsed)
      }}
    />
  )
}

/**
 * A list of strings: one text input per row, a remove control per row, and one
 * append control. Element edits become a whole new list, which the save plan
 * then writes as one `set` op at the list's path.
 * @param props - the string-list field.
 * @returns the editor.
 */
function StringListControl({ field, value, disabled, onChange }: FieldControlProps): ReactElement {
  const rows = listRows(value)
  return (
    <div className={CONFIG_CLASS.list}>
      {rows.map((row, index) => (
        <div className={CONFIG_CLASS.listRow} key={`${field.key}#${index}`}>
          <input
            type="text"
            className={CONFIG_CLASS.input}
            aria-label={`${field.label} ${index + 1}`}
            disabled={disabled}
            value={row}
            onChange={(event) => { onChange(listWith(rows, index, event.target.value)) }}
          />
          <button
            type="button"
            className={`${CONFIG_CLASS.button} ${CONFIG_CLASS.buttonQuiet}`}
            disabled={disabled}
            onClick={() => { onChange(listWithout(rows, index)) }}
          >
            {CONFIG_COPY.remove}
          </button>
        </div>
      ))}
      <div className={CONFIG_CLASS.listRow}>
        <button
          type="button"
          className={CONFIG_CLASS.button}
          disabled={disabled}
          onClick={() => { onChange(listAppended(rows)) }}
        >
          {CONFIG_COPY.add}
        </button>
      </div>
    </div>
  )
}
