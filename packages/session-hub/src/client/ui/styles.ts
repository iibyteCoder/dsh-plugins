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
 * The page is a small console of its own inside the Plugin detail page: a
 * tinted hero band with the title, one-line subtitle and four stat chips; a
 * two-column body — a sticky tool rail on the left (inline-SVG icon, Chinese
 * title, mono tool id, enabled dot, change count, active accent state) and the
 * selected tool's detail panel on the right (accent icon tile, title row with
 * mono id / change badge / disabled tag, description, then the field rows).
 *
 * Colour comes from the Host tokens where the Host has the notion
 * (`--dsw-alias-label-*`, `--dsw-alias-bg-layer-*`, `--dsw-alias-border-*`,
 * `--dsw-alias-state-success-primary`, `--dsw-alias-state-error-primary`), and
 * from one local accent pair — `--shub-accent` / `--shub-primary-grad` — that
 * follows the Host's DeepSeek-blue static palette in light mode and brightens
 * under `body[data-ds-dark-theme]`. Layout uses the Host's radius scale
 * (`--dsw-radius-*`) and mono stack (`--ds-font-family-code`), with a neutral
 * fallback so a renamed token degrades to readable text instead of invisible
 * text.
 *
 * Every class name is prefixed `shub-config`, so nothing here can collide with
 * the Host's own class names, and the strings live in {@link CONFIG_CLASS}
 * rather than in the `.tsx` files where they could drift apart.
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
  /** The tinted hero band: title, subtitle, stat chips, actions. */
  hero: 'shub-config__hero',
  /** The hero's text column. */
  heroMain: 'shub-config__hero-main',
  /** Small uppercase line above the title. */
  eyebrow: 'shub-config__eyebrow',
  /** Section title (24px/700). */
  title: 'shub-config__title',
  /** The one-sentence subtitle under the title. */
  subtitle: 'shub-config__subtitle',
  /** The stat chip row under the subtitle. */
  stats: 'shub-config__stats',
  /** One stat chip: a bold number and its label. */
  stat: 'shub-config__stat',
  /** The accent-tinted stat chip (the tool count). */
  statAccent: 'shub-config__stat--accent',
  /** The hero's right column holding the action buttons. */
  heroActions: 'shub-config__hero-actions',
  /** Action cluster: reset all and save. */
  actions: 'shub-config__actions',
  /** A button (secondary by default). */
  button: 'shub-config__button',
  /** The save button, the one emphasized action. */
  buttonPrimary: 'shub-config__button--primary',
  /** A quiet text action: the group reset. */
  buttonQuiet: 'shub-config__button--quiet',
  /** A line of copy standing in for the form (loading, unavailable, empty). */
  message: 'shub-config__message',
  /** The read-only line above the layout. */
  readOnly: 'shub-config__read-only',
  /** The save-failure notice bar (message + reload). */
  noticeBar: 'shub-config__notice-bar',
  /** The save-failure notice text. */
  notice: 'shub-config__notice',
  /** The two-column body: rail + detail panel. */
  layout: 'shub-config__layout',
  /** The left tool rail. */
  rail: 'shub-config__rail',
  /** The rail's small "工具" heading. */
  railLabel: 'shub-config__rail-label',
  /** One rail item. */
  railItem: 'shub-config__rail-item',
  /** The selected rail item. */
  railItemActive: 'shub-config__rail-item--active',
  /** The rail item's inline-SVG icon tile. */
  railIcon: 'shub-config__rail-icon',
  /** The rail item's text column (title + mono id). */
  railText: 'shub-config__rail-text',
  /** The rail item's Chinese title. */
  railTitle: 'shub-config__rail-title',
  /** The rail item's mono tool id. */
  railId: 'shub-config__rail-id',
  /** The rail item's enabled dot. */
  railDot: 'shub-config__rail-dot',
  /** The rail item's dot when the tool is switched off. */
  railDotOff: 'shub-config__rail-dot--off',
  /** The rail item's staged-change count badge. */
  railBadge: 'shub-config__rail-badge',
  /** Hairline separating the tools from the plugin-wide group. */
  railSep: 'shub-config__rail-sep',
  /** The stacked detail panels: every group is rendered in the same grid cell. */
  panels: 'shub-config__panels',
  /** One group's detail panel. */
  panel: 'shub-config__panel',
  /** The panel header: icon tile, title row, description, reset. */
  panelHead: 'shub-config__panel-head',
  /** The panel header's accent icon tile. */
  panelIcon: 'shub-config__panel-icon',
  /** The panel header's text column. */
  panelHeading: 'shub-config__panel-heading',
  /** Title line: title, mono id, change badge, disabled tag. */
  panelTitleRow: 'shub-config__panel-title-row',
  /** The panel title (18px/650). */
  panelTitle: 'shub-config__panel-title',
  /** A mono code chip (`session_list`, `enabled`). */
  code: 'shub-config__code',
  /** The panel header's one-line description. */
  panelDesc: 'shub-config__panel-desc',
  /** The group's "已改 N 项" change badge. */
  badge: 'shub-config__badge',
  /** The "已改" tag beside a field with a staged value. */
  tag: 'shub-config__tag',
  /** The muted "已停用" tag beside a tool whose `enabled` reads false. */
  tagMuted: 'shub-config__tag--muted',
  /** The field list inside the panel. */
  fields: 'shub-config__fields',
  /** One field row: label/key/hint on the left, control on the right. */
  field: 'shub-config__field',
  /** A field row whose control needs the full width (a string list). */
  fieldWide: 'shub-config__field--wide',
  /** The field's text column. */
  fieldInfo: 'shub-config__field-info',
  /** The line holding the label, code key and optional changed tag. */
  fieldLabelRow: 'shub-config__field-label-row',
  /** The field label (13.5px/600). */
  label: 'shub-config__label',
  /** The field's code key in monospace. */
  fieldKey: 'shub-config__field-key',
  /** The combined description + default/range hint under the label. */
  hint: 'shub-config__hint',
  /** The wrapper that places one control. */
  control: 'shub-config__control',
  /** A text, number, or select input. */
  input: 'shub-config__input',
  /** A select: at least 190px wide. */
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
 * Everything in it is scoped under `.shub-config` (or its own children) and
 * reads the Host's tokens, so it follows the active theme and cannot leak into
 * the Plugins page around it.
 */
export const CONFIG_STYLESHEET = `
.${CONFIG_CLASS.root} {
  --shub-accent: rgb(65, 118, 230);
  --shub-accent-soft: color-mix(in srgb, var(--shub-accent) 12%, transparent);
  --shub-accent-line: color-mix(in srgb, var(--shub-accent) 30%, transparent);
  --shub-primary-grad: linear-gradient(135deg, rgb(86, 134, 254), rgb(47, 94, 209));
  --shub-border: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  --shub-card: var(--dsw-alias-bg-layer-1, #ffffff);
  --shub-shadow: 0 1px 2px rgba(15, 17, 21, 0.05), 0 22px 48px -32px rgba(15, 17, 21, 0.45);
  --shub-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 13px;
  line-height: 1.5;
}
body[data-ds-dark-theme] .${CONFIG_CLASS.root} {
  --shub-accent: rgb(122, 170, 255);
  --shub-primary-grad: linear-gradient(135deg, rgb(122, 170, 255), rgb(65, 118, 230));
  --shub-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 22px 48px -32px rgba(0, 0, 0, 0.9);
}

.${CONFIG_CLASS.hero} {
  position: relative;
  overflow: hidden;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 24px;
  padding: 24px 26px 22px;
  border-radius: 20px;
  border: 1px solid var(--shub-accent-line);
  background:
    radial-gradient(760px 280px at 86% -40%, color-mix(in srgb, var(--shub-accent) 26%, transparent), transparent 65%),
    radial-gradient(520px 220px at 4% -30%, color-mix(in srgb, var(--shub-accent) 12%, transparent), transparent 70%),
    linear-gradient(180deg, var(--dsw-alias-bg-layer-1, #ffffff), var(--dsw-alias-bg-layer-1, #ffffff));
  box-shadow: var(--shub-shadow);
}
.${CONFIG_CLASS.hero}::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(circle, color-mix(in srgb, var(--shub-accent) 26%, transparent) 1px, transparent 1px);
  background-size: 15px 15px;
  -webkit-mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  opacity: 0.55;
}
.${CONFIG_CLASS.heroMain} {
  position: relative;
  min-width: 0;
}
.${CONFIG_CLASS.eyebrow} {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--shub-accent);
}
.${CONFIG_CLASS.title} {
  margin: 6px 0 0;
  font-size: 24px;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.${CONFIG_CLASS.subtitle} {
  margin: 8px 0 0;
  max-width: 540px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.stats} {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.${CONFIG_CLASS.stat} {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 10px;
  border: 1px solid var(--shub-border);
  background: color-mix(in srgb, var(--dsw-alias-bg-base, #ffffff) 72%, transparent);
}
.${CONFIG_CLASS.stat} b {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.${CONFIG_CLASS.stat} span {
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.statAccent} {
  border-color: var(--shub-accent-line);
  background: var(--shub-accent-soft);
}
.${CONFIG_CLASS.statAccent} b,
.${CONFIG_CLASS.statAccent} span {
  color: var(--shub-accent);
}
.${CONFIG_CLASS.heroActions} {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
}
.${CONFIG_CLASS.actions} {
  display: flex;
  align-items: center;
  gap: 8px;
}
.${CONFIG_CLASS.button} {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid var(--shub-border);
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, box-shadow 0.14s ease, filter 0.14s ease;
}
.${CONFIG_CLASS.button}:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.${CONFIG_CLASS.button}:disabled {
  opacity: 0.4;
  cursor: default;
}
.${CONFIG_CLASS.button}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--shub-accent));
  outline-offset: 2px;
}
.${CONFIG_CLASS.buttonPrimary} {
  border-color: transparent;
  background: var(--shub-primary-grad);
  color: #ffffff;
  box-shadow: 0 10px 20px -10px color-mix(in srgb, var(--shub-accent) 80%, transparent);
}
.${CONFIG_CLASS.buttonPrimary}:hover:not(:disabled) {
  background: var(--shub-primary-grad);
  filter: brightness(1.06);
}
.${CONFIG_CLASS.buttonQuiet} {
  height: 30px;
  padding: 0 10px;
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #4b5158);
  font-size: 12.5px;
  font-weight: 500;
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
  border: 1px solid var(--shub-border);
  border-radius: var(--dsw-radius-md, 12px);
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
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  border-radius: var(--dsw-radius-md, 12px);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 8%, transparent);
}
.${CONFIG_CLASS.notice} {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #dc2626);
}

.${CONFIG_CLASS.layout} {
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.${CONFIG_CLASS.rail} {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px;
  border-radius: 18px;
  border: 1px solid var(--shub-border);
  background: var(--shub-card);
  box-shadow: var(--shub-shadow);
}
.${CONFIG_CLASS.railLabel} {
  padding: 6px 8px 8px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.railItem} {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, box-shadow 0.14s ease;
}
.${CONFIG_CLASS.railItem}:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.${CONFIG_CLASS.railItem}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--shub-accent));
  outline-offset: 1px;
}
.${CONFIG_CLASS.railItemActive} {
  background: linear-gradient(135deg, var(--shub-accent-soft), transparent 130%);
  box-shadow: inset 0 0 0 1px var(--shub-accent-line);
}
.${CONFIG_CLASS.railIcon} {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--shub-border);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.railItemActive} .${CONFIG_CLASS.railIcon} {
  background: var(--shub-accent-soft);
  border-color: var(--shub-accent-line);
  color: var(--shub-accent);
}
.${CONFIG_CLASS.railText} {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.${CONFIG_CLASS.railTitle} {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.45;
}
.${CONFIG_CLASS.railItemActive} .${CONFIG_CLASS.railTitle} {
  font-weight: 600;
}
.${CONFIG_CLASS.railId} {
  font-family: var(--shub-mono);
  font-size: 10px;
  line-height: 1.4;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.railDot} {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-state-success-primary, #22c55e);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 16%, transparent);
}
.${CONFIG_CLASS.railDotOff} {
  background: var(--dsw-alias-label-tertiary, #6b7280);
  box-shadow: none;
  opacity: 0.7;
}
.${CONFIG_CLASS.railBadge} {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--shub-accent-soft);
  color: var(--shub-accent);
  font-size: 10.5px;
  font-weight: 600;
}
.${CONFIG_CLASS.railSep} {
  height: 1px;
  margin: 8px 6px;
  background: var(--shub-border);
}

/*
 * Every group panel is rendered into the same grid cell (row 1, column 1) and
 * only the active one is visible. The row therefore sizes to the tallest panel
 * once and does not change when the user switches tools — the page height stays
 * put instead of jumping with each group's field count. Visibility (not
 * display) keeps the cell occupied; a hidden panel is also out of the tab order
 * and the accessibility tree.
 */
.${CONFIG_CLASS.panels} {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
.${CONFIG_CLASS.panel} {
  grid-area: 1 / 1;
  visibility: hidden;
  pointer-events: none;
  border: 1px solid var(--shub-border);
  border-radius: 18px;
  background: var(--shub-card);
  box-shadow: var(--shub-shadow);
  overflow: hidden;
}
.${CONFIG_CLASS.panel}[data-active='true'] {
  visibility: visible;
  pointer-events: auto;
}
.${CONFIG_CLASS.panelHead} {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--shub-border);
  background: linear-gradient(180deg, color-mix(in srgb, var(--shub-accent) 6%, transparent), transparent);
}
.${CONFIG_CLASS.panelIcon} {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--shub-accent);
  background: linear-gradient(135deg, color-mix(in srgb, var(--shub-accent) 24%, transparent), color-mix(in srgb, var(--shub-accent) 6%, transparent));
  border: 1px solid var(--shub-accent-line);
}
.${CONFIG_CLASS.panelHeading} {
  flex: 1;
  min-width: 0;
}
.${CONFIG_CLASS.panelTitleRow} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.${CONFIG_CLASS.panelTitle} {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
  line-height: 1.4;
}
.${CONFIG_CLASS.code} {
  font-family: var(--shub-mono);
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 6px;
  border: 1px solid var(--shub-border);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.panelDesc} {
  margin: 3px 0 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.badge} {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--shub-accent-soft);
  color: var(--shub-accent);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.${CONFIG_CLASS.tag} {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--shub-accent-soft);
  color: var(--shub-accent);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.${CONFIG_CLASS.tagMuted} {
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  border: 1px solid var(--shub-border);
  color: var(--dsw-alias-label-secondary, #4b5158);
}

.${CONFIG_CLASS.fields} {
  padding: 2px 20px 8px;
}
.${CONFIG_CLASS.field} {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 16px 0;
}
.${CONFIG_CLASS.field} + .${CONFIG_CLASS.field} {
  border-top: 1px solid var(--shub-border);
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
}
.${CONFIG_CLASS.label} {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.5;
}
.${CONFIG_CLASS.fieldKey} {
  font-family: var(--shub-mono);
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.hint} {
  margin: 4px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.control} {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 200px;
  padding-top: 1px;
}
.${CONFIG_CLASS.fieldWide} .${CONFIG_CLASS.control} {
  justify-content: flex-start;
  width: 100%;
  min-width: 0;
}

.${CONFIG_CLASS.input} {
  box-sizing: border-box;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.${CONFIG_CLASS.input}:focus-visible {
  outline: none;
  border-color: var(--shub-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--shub-accent) 22%, transparent);
}
.${CONFIG_CLASS.input}:disabled {
  opacity: 0.6;
  cursor: default;
}
.${CONFIG_CLASS.inputSelect} {
  appearance: none;
  -webkit-appearance: none;
  min-width: 190px;
  padding-right: 32px;
  cursor: pointer;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'><path d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%2361666b' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>");
  background-repeat: no-repeat;
  background-position: right 11px center;
}
.${CONFIG_CLASS.inputNumber} {
  width: 120px;
  font-variant-numeric: tabular-nums;
}
.${CONFIG_CLASS.inputText} {
  width: 260px;
  max-width: 100%;
}

.${CONFIG_CLASS.switch} {
  box-sizing: border-box;
  position: relative;
  flex: none;
  width: 40px;
  height: 24px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  cursor: pointer;
  transition: background-color 0.16s ease, box-shadow 0.16s ease;
}
.${CONFIG_CLASS.switch}[aria-checked='true'] {
  background: var(--shub-primary-grad);
  box-shadow: 0 4px 10px -4px color-mix(in srgb, var(--shub-accent) 75%, transparent);
}
.${CONFIG_CLASS.switch}:disabled {
  opacity: 0.5;
  cursor: default;
}
.${CONFIG_CLASS.switch}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--shub-accent));
  outline-offset: 2px;
}
.${CONFIG_CLASS.thumb} {
  display: block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
  transition: transform 0.16s ease;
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

@media (max-width: 820px) {
  .${CONFIG_CLASS.hero} {
    flex-direction: column;
  }
  .${CONFIG_CLASS.heroActions} {
    align-items: flex-start;
  }
  .${CONFIG_CLASS.layout} {
    grid-template-columns: minmax(0, 1fr);
  }
  .${CONFIG_CLASS.rail} {
    position: static;
    flex-direction: row;
    flex-wrap: wrap;
  }
  .${CONFIG_CLASS.railLabel},
  .${CONFIG_CLASS.railSep} {
    display: none;
  }
  .${CONFIG_CLASS.railItem} {
    width: auto;
  }
  .${CONFIG_CLASS.railId} {
    display: none;
  }
}
`
