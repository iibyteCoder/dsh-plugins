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
 * Conventions kept from the Host's own settings form (copied markup and CSS, as
 * the plugin-author guide directs):
 *
 * - only `--dsw-alias-*` / `--dsw-radius-*` / `--dsw-focus-ring-*` tokens, so the
 *   section follows the active theme, with a neutral fallback in case a token is
 *   ever renamed;
 * - every class name is prefixed `shub-config`, so nothing here can collide with
 *   the Host's own class names, and the strings live in {@link CONFIG_CLASS}
 *   rather than in three `.tsx` files where they could drift apart.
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
  /** Title row: title, unsaved marker, actions. */
  header: 'shub-config__header',
  /** Section title. */
  title: 'shub-config__title',
  /** The "N 项未保存" marker. */
  meta: 'shub-config__meta',
  /** Action cluster at the right of the header. */
  actions: 'shub-config__actions',
  /** A button. */
  button: 'shub-config__button',
  /** The save button, which is the one emphasized action. */
  buttonPrimary: 'shub-config__button--primary',
  /** A destructive-ish action inside a row (a list row's remove). */
  buttonQuiet: 'shub-config__button--quiet',
  /** A line of copy standing in for the form (loading, unavailable, empty). */
  message: 'shub-config__message',
  /** The save-failure notice. */
  notice: 'shub-config__notice',
  /** The group list. */
  groups: 'shub-config__groups',
  /** One collapsible group. */
  group: 'shub-config__group',
  /** The group's header row. */
  groupHeader: 'shub-config__group-header',
  /** The group's disclosure toggle (title + chevron). */
  groupToggle: 'shub-config__group-toggle',
  /** The chevron glyph; rotated from its own `aria-expanded` parent. */
  chevron: 'shub-config__chevron',
  /** The group title. */
  groupTitle: 'shub-config__group-title',
  /** The group's changed marker. */
  badge: 'shub-config__badge',
  /** The group's controls. */
  groupBody: 'shub-config__group-body',
  /** One field row. */
  field: 'shub-config__field',
  /** A field row whose control needs the full width (a string list). */
  fieldWide: 'shub-config__field--wide',
  /** The label-and-control line of a field. */
  fieldHead: 'shub-config__field-head',
  /** The field label. */
  label: 'shub-config__label',
  /** The wrapper that places one control. */
  control: 'shub-config__control',
  /** The schema's own description of a field. */
  hint: 'shub-config__hint',
  /** A text, number, or select input. */
  input: 'shub-config__input',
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
 * Layout copies the Host settings form's proportions: 13px labels, 12px hints,
 * 34px inputs, hairline separators between rows, and a footer-aligned save.
 * Colours are theme tokens with a neutral fallback so a renamed token degrades to
 * readable text instead of invisible text.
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
  align-items: center;
  gap: 8px;
}
.${CONFIG_CLASS.title} {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}
.${CONFIG_CLASS.meta} {
  padding: 1px 8px;
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-4, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #4b5158);
  font-size: 12px;
  white-space: nowrap;
}
.${CONFIG_CLASS.actions} {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.${CONFIG_CLASS.button} {
  appearance: none;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-md, 8px);
  padding: 5px 14px;
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  cursor: pointer;
  background: var(--dsw-alias-bg-layer-3, #ffffff);
  color: var(--dsw-alias-label-primary, #1f2329);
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
  border-color: transparent;
  background: var(--dsw-alias-label-primary, #1f2329);
  color: var(--dsw-alias-bg-layer-3, #ffffff);
}
.${CONFIG_CLASS.buttonQuiet} {
  border-color: transparent;
  padding: 5px 8px;
  background: none;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.message} {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.notice} {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-error, #dc2626);
}
.${CONFIG_CLASS.groups} {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.${CONFIG_CLASS.group} {
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, #ffffff);
}
.${CONFIG_CLASS.groupHeader} {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 10px;
}
.${CONFIG_CLASS.groupToggle} {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.${CONFIG_CLASS.groupToggle}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #3b82f6));
  outline-offset: 1px;
}
.${CONFIG_CLASS.chevron} {
  flex: none;
  width: 12px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  transition: transform 120ms ease;
}
[aria-expanded='true'] > .${CONFIG_CLASS.chevron} {
  transform: rotate(90deg);
}
.${CONFIG_CLASS.groupTitle} {
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.${CONFIG_CLASS.badge} {
  flex: none;
  padding: 1px 6px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-4, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #4b5158);
  font-size: 11px;
}
.${CONFIG_CLASS.groupBody} {
  padding: 0 10px 4px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.${CONFIG_CLASS.field} {
  padding: 8px 0;
}
.${CONFIG_CLASS.field} + .${CONFIG_CLASS.field} {
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.${CONFIG_CLASS.fieldHead} {
  display: flex;
  align-items: center;
  gap: 12px;
}
.${CONFIG_CLASS.fieldWide} {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}
.${CONFIG_CLASS.label} {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.${CONFIG_CLASS.control} {
  display: flex;
  flex: none;
  justify-content: flex-end;
  min-width: 0;
}
.${CONFIG_CLASS.fieldWide} .${CONFIG_CLASS.control} {
  justify-content: flex-start;
}
.${CONFIG_CLASS.hint} {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.input} {
  box-sizing: border-box;
  height: 30px;
  padding: 0 10px;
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
  color: var(--dsw-alias-label-tertiary, #6b7280);
  cursor: default;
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
  background: var(--dsw-alias-label-primary-foreground, #ffffff);
  transition: transform 120ms ease;
}
.${CONFIG_CLASS.switch}[aria-checked='true'] .${CONFIG_CLASS.thumb} {
  transform: translateX(16px);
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
