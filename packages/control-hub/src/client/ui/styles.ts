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
 * tinted, compact hero band with the title, one-sentence subtitle and four stat
 * chips; below it ONE fixed-height console card with two panes — a left tool
 * rail (inline-SVG icon, Chinese title, a switch per tool, change badge, active
 * accent state; the plugin-wide group pinned in the rail's footer) and the
 * selected group's detail panel on the right (accent icon tile, title row,
 * description, reset, then the field rows in the console's only scrolling
 * region).
 *
 * The console is what keeps the page still. Both panes share one height
 * (`clamp(560px, 66vh, 640px)`); the right pane's field list scrolls inside the
 * card instead of growing it, so switching tools never changes the page height
 * and nothing has to stick to the viewport while the page scrolls.
 *
 * Colour comes from the Host tokens where the Host has the notion
 * (`--dsw-alias-label-*`, `--dsw-alias-bg-layer-*`, `--dsw-alias-border-*`,
 * `--dsw-alias-state-success-primary`, `--dsw-alias-state-error-primary`), and
 * from one local accent pair — `--control-hub-accent` / `--control-hub-primary-grad` — that
 * follows the Host's DeepSeek-blue static palette in light mode and brightens
 * under `body[data-ds-dark-theme]`. Layout uses the Host's radius scale
 * (`--dsw-radius-*`) and mono stack (`--ds-font-family-code`), with a neutral
 * fallback so a renamed token degrades to readable text instead of invisible
 * text.
 *
 * Every class name is prefixed `control-hub-config`, so nothing here can collide with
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
  root: 'control-hub-config',
  /** The tinted hero band: title, subtitle, stat chips, actions. */
  hero: 'control-hub-config__hero',
  /** The hero's text column. */
  heroMain: 'control-hub-config__hero-main',
  /** The decorative poster layer in the hero's bottom-right corner. */
  heroPoster: 'control-hub-config__hero-poster',
  /** The warm backdrop shape behind the poster character. */
  heroPosterDisc: 'control-hub-config__hero-poster-disc',
  /** The large Naiwa cutout on the poster. */
  heroPosterArt: 'control-hub-config__hero-poster-art',
  /** Small uppercase line above the title. */
  eyebrow: 'control-hub-config__eyebrow',
  /** Section title. */
  title: 'control-hub-config__title',
  /** The one-sentence subtitle under the title. */
  subtitle: 'control-hub-config__subtitle',
  /** The stat chip row under the subtitle. */
  stats: 'control-hub-config__stats',
  /** One stat chip: a bold number and its label. */
  stat: 'control-hub-config__stat',
  /** The accent-tinted stat chip (the tool count and a dirty unsaved count). */
  statAccent: 'control-hub-config__stat--accent',
  /** The hero's right column holding the action buttons. */
  heroActions: 'control-hub-config__hero-actions',
  /** Action cluster: reset all and save. */
  actions: 'control-hub-config__actions',
  /** A button (secondary by default). */
  button: 'control-hub-config__button',
  /** The save button, the one emphasized action. */
  buttonPrimary: 'control-hub-config__button--primary',
  /** A quiet text action: the group reset. */
  buttonQuiet: 'control-hub-config__button--quiet',
  /** Transient "✓ 已保存" confirmation beside the actions. */
  saved: 'control-hub-config__saved',
  /** A line of copy standing in for the form (loading, unavailable, empty). */
  message: 'control-hub-config__message',
  /** The read-only line above the console. */
  readOnly: 'control-hub-config__read-only',
  /** The save-failure notice bar (message + reload). */
  noticeBar: 'control-hub-config__notice-bar',
  /** The save-failure notice text. */
  notice: 'control-hub-config__notice',
  /** The fixed-height console card holding the rail and the panel. */
  console: 'control-hub-config__console',
  /** The left tool rail (a flex column: label, scrolling list, pinned footer). */
  rail: 'control-hub-config__rail',
  /** The rail's small "工具" heading and its bulk actions. */
  railLabel: 'control-hub-config__rail-label',
  /** A bulk enable/disable text action in the rail heading. */
  railBulk: 'control-hub-config__rail-bulk',
  /** The scrolling list of the nineteen tool rows, split into two sections. */
  railList: 'control-hub-config__rail-list',
  /** One rail section: its heading plus the tool rows under it. */
  railSection: 'control-hub-config__rail-section',
  /** The heading above one rail section (「会话工具」/「工作区工具」). */
  railSectionTitle: 'control-hub-config__rail-section-title',
  /** One rail row: a select button plus (for tools) a switch. */
  railItem: 'control-hub-config__rail-item',
  /** The selected rail row. */
  railItemActive: 'control-hub-config__rail-item--active',
  /** A rail row whose tool is switched off. */
  railItemOff: 'control-hub-config__rail-item--off',
  /** The rail row's label area: icon tile, title, badge. */
  railSelect: 'control-hub-config__rail-select',
  /** The rail row's inline-SVG icon tile. */
  railIcon: 'control-hub-config__rail-icon',
  /** The rail row's Chinese title. */
  railTitle: 'control-hub-config__rail-title',
  /** The rail row's staged-change count badge. */
  railBadge: 'control-hub-config__rail-badge',
  /** The "全局" tag on the plugin-wide group's row. */
  railGlobalTag: 'control-hub-config__rail-global-tag',
  /** The pinned footer holding the plugin-wide group's row. */
  railFoot: 'control-hub-config__rail-foot',
  /** One group's detail panel (the right pane of the console). */
  panel: 'control-hub-config__panel',
  /** The panel header: icon tile, title row, description, reset. */
  panelHead: 'control-hub-config__panel-head',
  /** The panel header's accent icon tile. */
  panelIcon: 'control-hub-config__panel-icon',
  /** The panel header's text column. */
  panelHeading: 'control-hub-config__panel-heading',
  /** Title line: title, mono id, change badge, disabled tag. */
  panelTitleRow: 'control-hub-config__panel-title-row',
  /** The panel title. */
  panelTitle: 'control-hub-config__panel-title',
  /** A mono code chip (`session_list`, `enabled`). */
  code: 'control-hub-config__code',
  /** The panel header's one-line description. */
  panelDesc: 'control-hub-config__panel-desc',
  /** The group's "已改 N 项" change badge. */
  badge: 'control-hub-config__badge',
  /** The "已改" tag beside a field with a staged value. */
  tag: 'control-hub-config__tag',
  /** The muted "已停用" tag beside a tool whose `enabled` reads false. */
  tagMuted: 'control-hub-config__tag--muted',
  /** The one-line note above the fields while the selected tool is switched off. */
  disabledNote: 'control-hub-config__disabled-note',
  /** The wrapper of the field list; carries the bottom fade. */
  fieldsWrap: 'control-hub-config__fields-wrap',
  /** The field list: the console's only scrolling region. */
  fields: 'control-hub-config__fields',
  /** One field row: label/key/hint on the left, control on the right. */
  field: 'control-hub-config__field',
  /** A field row whose control needs the full width (a string list). */
  fieldWide: 'control-hub-config__field--wide',
  /** The field's text column. */
  fieldInfo: 'control-hub-config__field-info',
  /** The line holding the label, code key and optional changed tag. */
  fieldLabelRow: 'control-hub-config__field-label-row',
  /** The field label. */
  label: 'control-hub-config__label',
  /** The field's code key in monospace. */
  fieldKey: 'control-hub-config__field-key',
  /** The combined description + default/range hint under the label. */
  hint: 'control-hub-config__hint',
  /** The wrapper that places one control. */
  control: 'control-hub-config__control',
  /** A text, number, or select input. */
  input: 'control-hub-config__input',
  /** A select. */
  inputSelect: 'control-hub-config__input--select',
  /** A number input. */
  inputNumber: 'control-hub-config__input--number',
  /** A plain text input. */
  inputText: 'control-hub-config__input--text',
  /** The toggle switch track (36×20; used in the rail and in field rows). */
  switch: 'control-hub-config__switch',
  /** The toggle switch thumb. */
  thumb: 'control-hub-config__thumb',
  /** A string-list editor. */
  list: 'control-hub-config__list',
  /** One string-list row. */
  listRow: 'control-hub-config__list-row',
} as const

/**
 * The section's stylesheet.
 *
 * Everything in it is scoped under `.control-hub-config` (or its own children) and
 * reads the Host's tokens, so it follows the active theme and cannot leak into
 * the Plugins page around it.
 */
export const CONFIG_STYLESHEET = `
.${CONFIG_CLASS.root} {
  --control-hub-accent: rgb(65, 118, 230);
  --control-hub-accent-soft: color-mix(in srgb, var(--control-hub-accent) 12%, transparent);
  --control-hub-accent-line: color-mix(in srgb, var(--control-hub-accent) 30%, transparent);
  --control-hub-primary-grad: linear-gradient(135deg, rgb(86, 134, 254), rgb(47, 94, 209));
  --control-hub-border: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  --control-hub-card: var(--dsw-alias-bg-layer-1, #ffffff);
  --control-hub-shadow: 0 1px 2px rgba(15, 17, 21, 0.05), 0 22px 48px -32px rgba(15, 17, 21, 0.45);
  --control-hub-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 13px;
  line-height: 1.5;
}
body[data-ds-dark-theme] .${CONFIG_CLASS.root} {
  --control-hub-accent: rgb(122, 170, 255);
  --control-hub-primary-grad: linear-gradient(135deg, rgb(122, 170, 255), rgb(65, 118, 230));
  --control-hub-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 22px 48px -32px rgba(0, 0, 0, 0.9);
}

.${CONFIG_CLASS.hero} {
  position: relative;
  overflow: hidden;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 24px;
  min-height: 244px;
  padding: 17px 22px 15px;
  border-radius: 20px;
  border: 1px solid var(--control-hub-accent-line);
  background:
    radial-gradient(760px 280px at 86% -40%, color-mix(in srgb, var(--control-hub-accent) 26%, transparent), transparent 65%),
    radial-gradient(520px 220px at 4% -30%, color-mix(in srgb, var(--control-hub-accent) 12%, transparent), transparent 70%),
    linear-gradient(180deg, var(--dsw-alias-bg-layer-1, #ffffff), var(--dsw-alias-bg-layer-1, #ffffff));
  box-shadow: var(--control-hub-shadow);
}
.${CONFIG_CLASS.hero}::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(circle, color-mix(in srgb, var(--control-hub-accent) 26%, transparent) 1px, transparent 1px);
  background-size: 15px 15px;
  -webkit-mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  opacity: 0.55;
}
.${CONFIG_CLASS.heroMain} {
  position: relative;
  flex: 1;
  min-width: 0;
  padding-right: 204px;
  z-index: 1;
}
.${CONFIG_CLASS.heroPoster} {
  position: absolute;
  right: 22px;
  bottom: -38px;
  width: 228px;
  height: 236px;
  z-index: 0;
  pointer-events: none;
  transform: rotate(-4deg);
  transform-origin: 60% 70%;
}
.${CONFIG_CLASS.heroPoster}::before,
.${CONFIG_CLASS.heroPoster}::after {
  content: '';
  position: absolute;
  z-index: 2;
  background: #fff7cf;
  clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
}
.${CONFIG_CLASS.heroPoster}::before {
  left: -8px;
  top: 36px;
  width: 19px;
  height: 19px;
  transform: rotate(-14deg);
}
.${CONFIG_CLASS.heroPoster}::after {
  right: 8px;
  top: 2px;
  width: 11px;
  height: 11px;
  background: #ffe36e;
}
.${CONFIG_CLASS.heroPosterDisc} {
  position: absolute;
  inset: 10px 0 0 2px;
  border-radius: 48% 52% 43% 57% / 55% 44% 56% 45%;
  background: linear-gradient(145deg, #ffe36e, #f6c63c);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35), 0 16px 30px -16px rgba(240, 185, 40, 0.55);
  transform: rotate(7deg);
}
.${CONFIG_CLASS.heroPosterArt} {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 14px 16px rgba(74, 50, 0, 0.22));
}
.${CONFIG_CLASS.eyebrow} {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--control-hub-accent);
}
.${CONFIG_CLASS.title} {
  margin: 4px 0 0;
  font-size: 22px;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.${CONFIG_CLASS.subtitle} {
  margin: 5px 0 0;
  max-width: 620px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.stats} {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 11px;
}
.${CONFIG_CLASS.stat} {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 10px;
  border: 1px solid var(--control-hub-border);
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
  border-color: var(--control-hub-accent-line);
  background: var(--control-hub-accent-soft);
}
.${CONFIG_CLASS.statAccent} b,
.${CONFIG_CLASS.statAccent} span {
  color: var(--control-hub-accent);
}
.${CONFIG_CLASS.heroActions} {
  position: relative;
  z-index: 1;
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
  border: 1px solid var(--control-hub-border);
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
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--control-hub-accent));
  outline-offset: 2px;
}
.${CONFIG_CLASS.buttonPrimary} {
  border-color: transparent;
  background: var(--control-hub-primary-grad);
  color: #ffffff;
  box-shadow: 0 10px 20px -10px color-mix(in srgb, var(--control-hub-accent) 80%, transparent);
}
.${CONFIG_CLASS.buttonPrimary}:hover:not(:disabled) {
  background: var(--control-hub-primary-grad);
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
.${CONFIG_CLASS.saved} {
  position: absolute;
  top: 42px;
  right: 4px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--dsw-alias-state-success-primary, #16a34a);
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
  border: 1px solid var(--control-hub-border);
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

/*
 * The console: one card, two panes, one fixed height.
 *
 * The left pane lists the nineteen tools in two headed sections (session tools,
 * workspace tools; scrolling if the viewport is short) and pins the plugin-wide
 * group to its footer; the right pane shows the selected
 * group with its header fixed and only its field list scrolling. The height of
 * the card therefore never depends on the selected group, and no pane pins
 * itself to the viewport — the page scrolls the whole card as one block.
 */
.${CONFIG_CLASS.console} {
  display: grid;
  grid-template-columns: 252px minmax(0, 1fr);
  height: clamp(560px, 66vh, 640px);
  border: 1px solid var(--control-hub-border);
  border-radius: 18px;
  background: var(--control-hub-card);
  box-shadow: var(--control-hub-shadow);
  overflow: hidden;
}
.${CONFIG_CLASS.rail} {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 10px 8px 8px;
  border-right: 1px solid var(--control-hub-border);
  background: color-mix(in srgb, var(--control-hub-accent) 4%, var(--dsw-alias-bg-layer-1, #ffffff));
  overflow: hidden;
}
.${CONFIG_CLASS.railLabel} {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 8px 8px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.railBulk} {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  text-transform: none;
  color: var(--control-hub-accent);
  cursor: pointer;
}
.${CONFIG_CLASS.railBulk} + .${CONFIG_CLASS.railBulk} {
  margin-left: 8px;
}
.${CONFIG_CLASS.railBulk}:hover:not(:disabled) {
  text-decoration: underline;
}
.${CONFIG_CLASS.railBulk}:disabled {
  opacity: 0.4;
  cursor: default;
}
.${CONFIG_CLASS.railBulk}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--control-hub-accent));
  outline-offset: 2px;
  border-radius: 3px;
}
.${CONFIG_CLASS.railList} {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 -4px;
  padding: 0 4px;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-tertiary, #6b7280) 45%, transparent) transparent;
}
.${CONFIG_CLASS.railList}::-webkit-scrollbar {
  width: 8px;
}
.${CONFIG_CLASS.railList}::-webkit-scrollbar-thumb {
  border-radius: 999px;
  border: 2px solid transparent;
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary, #6b7280) 40%, transparent);
  background-clip: content-box;
}
.${CONFIG_CLASS.railSection} {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.${CONFIG_CLASS.railSection} + .${CONFIG_CLASS.railSection} {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--control-hub-border);
}
.${CONFIG_CLASS.railSectionTitle} {
  flex: none;
  padding: 4px 8px 3px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.${CONFIG_CLASS.railFoot} {
  flex: none;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--control-hub-border);
}
.${CONFIG_CLASS.railFoot} .${CONFIG_CLASS.railItem} {
  background: color-mix(in srgb, var(--control-hub-accent) 3%, transparent);
}
.${CONFIG_CLASS.railItem} {
  display: flex;
  align-items: center;
  gap: 6px;
  border-radius: 11px;
  padding: 7px 7px 7px 5px;
  transition: background-color 0.14s ease, box-shadow 0.14s ease;
}
.${CONFIG_CLASS.railItem}:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.${CONFIG_CLASS.railItemActive} {
  background: linear-gradient(135deg, var(--control-hub-accent-soft), transparent 130%);
  box-shadow: inset 0 0 0 1px var(--control-hub-accent-line);
}
.${CONFIG_CLASS.railItemOff} .${CONFIG_CLASS.railTitle} {
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.railItemOff} .${CONFIG_CLASS.railIcon} {
  opacity: 0.55;
}
.${CONFIG_CLASS.railSelect} {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 9px;
  min-width: 0;
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 9px;
}
.${CONFIG_CLASS.railSelect}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--control-hub-accent));
  outline-offset: 1px;
}
.${CONFIG_CLASS.railIcon} {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--control-hub-border);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.railItemActive} .${CONFIG_CLASS.railIcon} {
  background: var(--control-hub-accent-soft);
  border-color: var(--control-hub-accent-line);
  color: var(--control-hub-accent);
}
.${CONFIG_CLASS.railTitle} {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.${CONFIG_CLASS.railItemActive} .${CONFIG_CLASS.railTitle} {
  font-weight: 600;
}
.${CONFIG_CLASS.railBadge} {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--control-hub-accent-soft);
  color: var(--control-hub-accent);
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.${CONFIG_CLASS.railGlobalTag} {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--control-hub-border);
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}

.${CONFIG_CLASS.panel} {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--control-hub-card);
}
.${CONFIG_CLASS.panelHead} {
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 20px 14px;
  border-bottom: 1px solid var(--control-hub-border);
  background: linear-gradient(180deg, color-mix(in srgb, var(--control-hub-accent) 6%, transparent), transparent);
}
.${CONFIG_CLASS.panelIcon} {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--control-hub-accent);
  background: linear-gradient(135deg, color-mix(in srgb, var(--control-hub-accent) 24%, transparent), color-mix(in srgb, var(--control-hub-accent) 6%, transparent));
  border: 1px solid var(--control-hub-accent-line);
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
  font-family: var(--control-hub-mono);
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 6px;
  border: 1px solid var(--control-hub-border);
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
  background: var(--control-hub-accent-soft);
  color: var(--control-hub-accent);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.${CONFIG_CLASS.tag} {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--control-hub-accent-soft);
  color: var(--control-hub-accent);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.${CONFIG_CLASS.tagMuted} {
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  border: 1px solid var(--control-hub-border);
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.disabledNote} {
  flex: none;
  margin: 10px 20px 0;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--control-hub-border);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #4b5158);
}

/*
 * The field list is the console's only scrolling region. The wrapper carries a
 * short bottom fade so a clipped row reads as "scroll for more" rather than as a
 * broken layout.
 */
.${CONFIG_CLASS.fieldsWrap} {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}
.${CONFIG_CLASS.fieldsWrap}::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 22px;
  pointer-events: none;
  background: linear-gradient(180deg, transparent, var(--control-hub-card));
}
.${CONFIG_CLASS.fields} {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 20px 8px;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-tertiary, #6b7280) 45%, transparent) transparent;
}
.${CONFIG_CLASS.fields}::-webkit-scrollbar {
  width: 8px;
}
.${CONFIG_CLASS.fields}::-webkit-scrollbar-thumb {
  border-radius: 999px;
  border: 2px solid transparent;
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary, #6b7280) 40%, transparent);
  background-clip: content-box;
}
.${CONFIG_CLASS.field} {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 0;
}
.${CONFIG_CLASS.field} + .${CONFIG_CLASS.field} {
  border-top: 1px solid var(--control-hub-border);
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
  font-family: var(--control-hub-mono);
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
  border-color: var(--control-hub-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--control-hub-accent) 22%, transparent);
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
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  cursor: pointer;
  transition: background-color 0.16s ease, box-shadow 0.16s ease;
}
.${CONFIG_CLASS.switch}[aria-checked='true'] {
  background: var(--control-hub-primary-grad);
  box-shadow: 0 4px 10px -4px color-mix(in srgb, var(--control-hub-accent) 75%, transparent);
}
.${CONFIG_CLASS.switch}:disabled {
  opacity: 0.5;
  cursor: default;
}
.${CONFIG_CLASS.switch}:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--control-hub-accent));
  outline-offset: 2px;
}
.${CONFIG_CLASS.thumb} {
  display: block;
  width: 16px;
  height: 16px;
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
    min-height: 0;
  }
  .${CONFIG_CLASS.heroMain} {
    padding-right: 0;
  }
  .${CONFIG_CLASS.heroActions} {
    align-items: flex-start;
  }
  .${CONFIG_CLASS.heroPoster} {
    position: relative;
    right: auto;
    bottom: auto;
    order: 3;
    align-self: flex-end;
    width: 160px;
    height: 166px;
    margin: -18px -4px -10px 0;
  }
  .${CONFIG_CLASS.console} {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
  .${CONFIG_CLASS.rail} {
    border-right: 0;
    border-bottom: 1px solid var(--control-hub-border);
    padding: 8px 10px;
    overflow: visible;
  }
  .${CONFIG_CLASS.railLabel} {
    padding: 2px 6px 6px;
  }
  .${CONFIG_CLASS.railList} {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 6px;
    overflow: visible;
    margin: 0;
    padding: 0;
  }
  .${CONFIG_CLASS.railItem} {
    padding: 4px 6px;
  }
  .${CONFIG_CLASS.railFoot} {
    margin-top: 8px;
    padding-top: 8px;
  }
  .${CONFIG_CLASS.railFoot} .${CONFIG_CLASS.railItem} {
    width: fit-content;
  }
  .${CONFIG_CLASS.fields} {
    overflow-y: visible;
    flex: none;
  }
  .${CONFIG_CLASS.fieldsWrap} {
    display: block;
  }
  .${CONFIG_CLASS.fieldsWrap}::after {
    display: none;
  }
}
`
