/**
 * The configuration section's class names and stylesheet.
 *
 * The section ships its own styles for two reasons: this package may not load
 * another plugin's client package as a module (the page's module table answers
 * only a fixed set of ids), and the build has no CSS pipeline — `lib/client.js`
 * is produced by esbuild from `.tsx` alone, so a `.css` import would either be
 * inlined as text or fail the build. The stylesheet is therefore one string that
 * the panel appends to `document.head` once.
 *
 * ## Design source
 *
 * Every value below is taken from the Host's own settings form and page tokens
 * rather than invented here, so the section reads as part of the plugin detail
 * page instead of a widget pasted into it:
 *
 * - **Colour** — only `--dsw-alias-*` tokens (`label-primary/secondary/tertiary`,
 *   `bg-base/layer-1/2/3`, `border-l1..l4`, `brand-primary`,
 *   `button-primary-fill/hover`, `label-primary-foreground`,
 *   `interactive-bg-hover`, `state-error-primary`, `state-business-primary`,
 *   `switch-thumb`), each with a neutral fallback so a renamed token degrades to
 *   readable text instead of invisible text. The page follows the active theme.
 * - **Geometry** — `--dsw-radius-sm/md/xl`, `--dsw-font-mono`,
 *   `--dsw-focus-ring-width/color`; the Host form's 34px inputs, 13px labels,
 *   12px hints, hairline `.5px` separators and 8px between cards.
 * - **Hierarchy** — a 16px/600 page title with a one-sentence subtitle and a
 *   right-aligned action pair; one bordered `bg-layer-1` card per tool whose
 *   header (title · mono tool id · status/change badges · quiet reset) stays
 *   visible while collapsed and hovers with `interactive-bg-hover`; an expanded
 *   body of label/key/hint rows with the control aligned to the right; and a
 *   softer tinted notice bar in the error colour for a failed or stale save.
 *
 * Every class name is prefixed `shub-config`, so nothing here can collide with
 * the Host's own class names, and the strings live in {@link CONFIG_CLASS}
 * rather than in three `.tsx` files where they could drift apart.
 */

/**
 * One class name per rendered element.
 *
 * `test/client/view-model.test.ts` asserts that each of these appears in
 * {@link CONFIG_STYLESHEET}, so a renamed class cannot silently lose its rules.
 */
export const CONFIG_CLASS = {
  /** Section root. */
  root: 'shub-config',
  /** Top header: title + subtitle on the left, actions on the right. */
  header: 'shub-config__header',
  /** Title/subtitle block inside the header. */
  heading: 'shub-config__heading',
  /** Title line: the title and the "N 项未保存" marker. */
  titleRow: 'shub-config__title-row',
  /** Section title (16px/600). */
  title: 'shub-config__title',
  /** The one-sentence subtitle under the title. */
  subtitle: 'shub-config__subtitle',
  /** The "N 项未保存" marker. */
  meta: 'shub-config__meta',
  /** Action cluster at the right of the header. */
  actions: 'shub-config__actions',
  /** A button (secondary by default). */
  button: 'shub-config__button',
  /** The save button, the one emphasized action. */
  buttonPrimary: 'shub-config__button--primary',
  /** A quiet action: group/list reset and list remove/add. */
  buttonQuiet: 'shub-config__button--quiet',
  /** A line of copy standing in for the form (loading, unavailable, empty). */
  message: 'shub-config__message',
  /** The read-only line above the groups. */
  readOnly: 'shub-config__read-only',
  /** The save-failure notice bar (message + reload). */
  noticeBar: 'shub-config__notice-bar',
  /** The save-failure notice text. */
  notice: 'shub-config__notice',
  /** The group list. */
  groups: 'shub-config__groups',
  /** One collapsible group card. */
  group: 'shub-config__group',
  /** The group's always-visible header row. */
  groupHeader: 'shub-config__group-header',
  /** The group's disclosure toggle (chevron + title row + description). */
  groupToggle: 'shub-config__group-toggle',
  /** The inline-SVG chevron; rotated from its own `aria-expanded` parent. */
  chevron: 'shub-config__chevron',
  /** The text block beside the chevron. */
  groupHeading: 'shub-config__group-heading',
  /** Title line: title, mono tool id, change badge, disabled tag. */
  groupTitleRow: 'shub-config__group-title-row',
  /** The group title. */
  groupTitle: 'shub-config__group-title',
  /** The tool id in monospace (`session_list`). */
  groupKey: 'shub-config__group-key',
  /** The group's one-sentence description, shown even when collapsed. */
  groupDescription: 'shub-config__group-description',
  /** The group's "已改 N 项" change badge. */
  badge: 'shub-config__badge',
  /** The "已停用" tag beside a tool whose `enabled` reads false. */
  disabledTag: 'shub-config__tag--disabled',
  /** The "已改" tag beside a field with a staged value. */
  changedTag: 'shub-config__tag--changed',
  /** The group's expanded body. */
  groupBody: 'shub-config__group-body',
  /** One field row: label/key/hint on the left, control on the right. */
  field: 'shub-config__field',
  /** A field row whose control needs the full width (a string list). */
  fieldWide: 'shub-config__field--wide',
  /** The field's text column. */
  fieldInfo: 'shub-config__field-info',
  /** The line holding the label, code key and optional changed tag. */
  fieldLabelRow: 'shub-config__field-label-row',
  /** The field label (13px/500). */
  label: 'shub-config__label',
  /** The field's code key in monospace (11px/tertiary). */
  fieldKey: 'shub-config__field-key',
  /** The combined description + default/range hint under the label. */
  hint: 'shub-config__hint',
  /** The wrapper that places one control. */
  control: 'shub-config__control',
  /** A text, number, or select input. */
  input: 'shub-config__input',
  /** A select: at least 180px wide. */
  inputSelect: 'shub-config__input--select',
  /** A number input: about 120px wide. */
  inputNumber: 'shub-config__input--number',
  /** A plain text input: about 260px wide. */
  inputText: 'shub-config__input--text',
  /** The toggle switch track. */
  switch: 'shub-config__switch',
  /** The toggle switch thumb. */
  thumb: 'shub-config__thumb',
  /** A string-list editor. */
  list: 'shub-config__list',
  /** One string-list row. */
  listRow: 'shub-config__list-row',
} as const

/**
 * The section's stylesheet.
 *
 * Layout follows the Host settings form's proportions: 16px page title, 13px
 * labels, 12px hints, 34px inputs, hairline separators between field rows, and
 * actions aligned to the top right. Colours are theme tokens with a neutral
 * fallback so a renamed token degrades to readable text instead of invisible
 * text.
 */
export const CONFIG_STYLESHEET = `
.${CONFIG_CLASS.root} {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.${CONFIG_CLASS.header} {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 16px;
}
.${CONFIG_CLASS.heading} {
  flex: 1;
  min-width: 220px;
}
.${CONFIG_CLASS.titleRow} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.${CONFIG_CLASS.title} {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0;
}
.${CONFIG_CLASS.heading} > .${CONFIG_CLASS.message} {
  margin-top: 4px;
}
.${CONFIG_CLASS.subtitle} {
  max-width: 760px;
  margin: 4px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.meta} {
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 12%, transparent);
  color: var(--dsw-alias-state-business-primary, #3b82f6);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}
.${CONFIG_CLASS.actions} {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.${CONFIG_CLASS.button} {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.${CONFIG_CLASS.button}:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.${CONFIG_CLASS.button}:disabled {
  opacity: 0.4;
  cursor: default;
}
.${CONFIG_CLASS.button}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #3b82f6));
  outline-offset: 1px;
}
.${CONFIG_CLASS.buttonPrimary} {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-label-primary, #1f2329));
  color: var(--dsw-alias-label-primary-foreground, #ffffff);
}
.${CONFIG_CLASS.buttonPrimary}:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill, #1f2329));
}
.${CONFIG_CLASS.buttonQuiet} {
  height: 28px;
  padding: 0 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #4b5158);
  font-size: 12px;
}
.${CONFIG_CLASS.buttonQuiet}:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
  color: var(--dsw-alias-label-primary, #1f2329);
}
.${CONFIG_CLASS.message} {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.readOnly} {
  margin: 0;
  padding: 10px 14px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.noticeBar} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 14px;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  border-radius: var(--dsw-radius-md, 8px);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 8%, transparent);
}
.${CONFIG_CLASS.notice} {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.${CONFIG_CLASS.groups} {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.${CONFIG_CLASS.group} {
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
}
.${CONFIG_CLASS.groupHeader} {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px;
  transition: background-color 120ms ease;
}
.${CONFIG_CLASS.groupHeader}:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.${CONFIG_CLASS.groupToggle} {
  display: flex;
  flex: 1;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.${CONFIG_CLASS.groupToggle}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #3b82f6));
  outline-offset: 2px;
  border-radius: var(--dsw-radius-sm, 6px);
}
.${CONFIG_CLASS.chevron} {
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  transition: transform 120ms ease;
}
[aria-expanded='true'] > .${CONFIG_CLASS.chevron} {
  transform: rotate(90deg);
}
.${CONFIG_CLASS.groupHeading} {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.${CONFIG_CLASS.groupTitleRow} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.${CONFIG_CLASS.groupTitle} {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}
.${CONFIG_CLASS.groupKey} {
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.groupDescription} {
  display: block;
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.6;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.badge} {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 12%, transparent);
  color: var(--dsw-alias-state-business-primary, #3b82f6);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}
.${CONFIG_CLASS.disabledTag} {
  flex: none;
  padding: 1px 7px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #4b5158);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}
.${CONFIG_CLASS.changedTag} {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 12%, transparent);
  color: var(--dsw-alias-state-business-primary, #3b82f6);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
}
.${CONFIG_CLASS.groupBody} {
  padding: 0 16px 4px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.${CONFIG_CLASS.field} {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
}
.${CONFIG_CLASS.field} + .${CONFIG_CLASS.field} {
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.${CONFIG_CLASS.fieldWide} {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
.${CONFIG_CLASS.fieldInfo} {
  flex: 1;
  min-width: 0;
}
.${CONFIG_CLASS.fieldLabelRow} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.${CONFIG_CLASS.label} {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.${CONFIG_CLASS.fieldKey} {
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.hint} {
  margin: 3px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.control} {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  min-width: 176px;
}
.${CONFIG_CLASS.fieldWide} .${CONFIG_CLASS.control} {
  justify-content: flex-start;
  width: 100%;
  min-width: 0;
}
.${CONFIG_CLASS.input} {
  box-sizing: border-box;
  height: 34px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, #ffffff);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.${CONFIG_CLASS.input}:focus-visible {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, #3b82f6);
}
.${CONFIG_CLASS.input}:disabled {
  opacity: 0.6;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  cursor: default;
}
.${CONFIG_CLASS.inputSelect} {
  min-width: 180px;
  max-width: 100%;
}
.${CONFIG_CLASS.inputNumber} {
  width: 120px;
}
.${CONFIG_CLASS.inputText} {
  width: 260px;
  max-width: 100%;
}
.${CONFIG_CLASS.switch} {
  box-sizing: border-box;
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  cursor: pointer;
  transition: background-color 120ms ease;
}
.${CONFIG_CLASS.switch}[aria-checked='true'] {
  background: var(--dsw-alias-brand-primary, #3b82f6);
}
.${CONFIG_CLASS.switch}:disabled {
  opacity: 0.5;
  cursor: default;
}
.${CONFIG_CLASS.switch}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #3b82f6));
  outline-offset: 2px;
}
.${CONFIG_CLASS.thumb} {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb, #ffffff);
  transition: transform 120ms ease, background-color 120ms ease;
}
.${CONFIG_CLASS.switch}[aria-checked='true'] .${CONFIG_CLASS.thumb} {
  transform: translateX(16px);
  background: var(--dsw-alias-label-primary-foreground, #ffffff);
}
.${CONFIG_CLASS.list} {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
}
.${CONFIG_CLASS.listRow} {
  display: flex;
  align-items: center;
  gap: 6px;
}
.${CONFIG_CLASS.listRow} .${CONFIG_CLASS.input} {
  flex: 1;
  min-width: 0;
}
`
