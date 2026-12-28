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
 * region). A decorative companion below that region mirrors the form's idle,
 * dirty, saving, saved and locked states through pose and lightweight motion.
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
  /** The oversized eye pair peeking from the poster's backdrop silhouette. */
  heroPosterFace: 'control-hub-config__hero-poster-face',
  /** The loading thought bubble beside the curious hero pose. */
  heroPosterBubble: 'control-hub-config__hero-poster-bubble',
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
  /** The console's positioning frame; hosts the peeking character behind it. */
  consoleFrame: 'control-hub-config__console-frame',
  /** The peeking Naiwa layer around the console's top edge. */
  consolePeek: 'control-hub-config__console-peek',
  /** The yellow crown and eyes peeking from behind the card. */
  consolePeekHead: 'control-hub-config__console-peek-head',
  /** The layer holding the two fingers gripping the card. */
  consolePeekHands: 'control-hub-config__console-peek-hands',
  /** One hand on the console edge. */
  consolePeekHand: 'control-hub-config__console-peek-hand',
  /** A pair of CSS-drawn Naiwa eyes. */
  naiwaEyes: 'control-hub-config__naiwa-eyes',
  /** One eye of the pair. */
  naiwaEye: 'control-hub-config__naiwa-eye',
  /** The green iris inside one eye. */
  naiwaEyeIris: 'control-hub-config__naiwa-eye-iris',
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
  /** The decorative Naiwa companion in the group panel's footer. */
  companion: 'control-hub-config__companion',
  /** The warm halo behind the companion. */
  companionSun: 'control-hub-config__companion-sun',
  /** The little sparkles around the companion. */
  companionStars: 'control-hub-config__companion-stars',
  /** The punctuation bubble shown while the form has something to say. */
  companionBubble: 'control-hub-config__companion-bubble',
  /** The companion artwork for the current form state. */
  companionArt: 'control-hub-config__companion-art',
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
  --control-hub-butter: #ffd860;
  --control-hub-butter-soft: #fff0b8;
  --control-hub-butter-wash: #fff8e4;
  --control-hub-butter-line: rgba(177, 123, 17, 0.28);
  --control-hub-belly: #fff2cf;
  --control-hub-belly-deep: #ffe7a7;
  --control-hub-belly-ink: #5d4408;
  --control-hub-sun-ink: #5d4408;
  --control-hub-hand: #6b5a40;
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
  --control-hub-butter: #e6b43b;
  --control-hub-butter-soft: rgba(243, 198, 82, 0.15);
  --control-hub-butter-wash: #272317;
  --control-hub-butter-line: rgba(255, 213, 102, 0.26);
  --control-hub-belly: rgba(255, 223, 151, 0.12);
  --control-hub-belly-deep: rgba(255, 223, 151, 0.19);
  --control-hub-sun-ink: #ffe6a2;
  --control-hub-hand: #a18a65;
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
  border: 1px solid var(--control-hub-butter-line);
  background:
    radial-gradient(760px 280px at 86% -40%, color-mix(in srgb, var(--control-hub-butter) 40%, transparent), transparent 65%),
    radial-gradient(520px 220px at 4% -30%, color-mix(in srgb, var(--control-hub-butter) 20%, transparent), transparent 70%),
    linear-gradient(180deg, var(--control-hub-butter-wash), var(--control-hub-card));
  box-shadow: var(--control-hub-shadow);
}
.${CONFIG_CLASS.hero}::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(circle, color-mix(in srgb, var(--control-hub-butter) 38%, transparent) 1px, transparent 1px);
  background-size: 15px 15px;
  -webkit-mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  mask-image: radial-gradient(420px 200px at 88% 0%, #000, transparent 72%);
  opacity: 0.7;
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
  z-index: 3;
  background: #fff7cf;
  clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
}
.${CONFIG_CLASS.heroPoster}::before {
  left: -8px;
  top: 36px;
  width: 19px;
  height: 19px;
  transform: rotate(-14deg);
  animation: dsh-control-hub-glow 2.8s ease-in-out infinite;
}
.${CONFIG_CLASS.heroPoster}::after {
  right: 8px;
  top: 2px;
  width: 11px;
  height: 11px;
  background: #ffe36e;
  animation: dsh-control-hub-glow 2.3s ease-in-out 0.7s infinite;
}
.${CONFIG_CLASS.heroPosterDisc} {
  position: absolute;
  inset: 10px 0 0 2px;
  border-radius: 48% 52% 43% 57% / 55% 44% 56% 45%;
  background: linear-gradient(145deg, #ffe36e, #f6c63c);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35), 0 16px 30px -16px rgba(240, 185, 40, 0.55);
  transform: rotate(7deg);
  animation: dsh-control-hub-halo 6s ease-in-out infinite;
}
.${CONFIG_CLASS.heroPosterArt} {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 14px 16px rgba(74, 50, 0, 0.22));
  transform-origin: 50% 95%;
  animation: dsh-control-hub-float 5.2s ease-in-out infinite;
}
.${CONFIG_CLASS.heroPosterFace} {
  position: absolute;
  left: 12px;
  top: 38px;
  z-index: 1;
  display: inline-flex;
  font-size: 13px;
  line-height: 0;
  opacity: 0.95;
  filter: drop-shadow(0 2px 3px rgba(92, 58, 0, 0.24));
  transform: rotate(-5deg);
}
.${CONFIG_CLASS.heroPoster}[data-pose='curious'] .${CONFIG_CLASS.heroPosterArt} {
  animation-duration: 3.4s;
}
.${CONFIG_CLASS.heroPoster}[data-pose='standing'] .${CONFIG_CLASS.heroPosterArt} {
  animation: none;
  filter: drop-shadow(0 14px 16px rgba(74, 50, 0, 0.18)) saturate(0.82);
  opacity: 0.9;
}
.${CONFIG_CLASS.heroPoster}[data-pose='standing'] .${CONFIG_CLASS.heroPosterDisc} {
  animation: none;
  opacity: 0.82;
}
.${CONFIG_CLASS.heroPosterBubble} {
  position: absolute;
  left: -12px;
  top: 26px;
  z-index: 4;
  width: 46px;
  height: 30px;
  box-sizing: border-box;
  border: 1px solid rgba(203, 152, 26, 0.35);
  border-radius: 16px 16px 16px 5px;
  background: #fffdf6;
  box-shadow: 0 9px 16px -10px rgba(90, 60, 0, 0.45);
  transform: rotate(-5deg);
  animation: dsh-control-hub-bubble-pop 0.3s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
}
.${CONFIG_CLASS.heroPosterBubble}::before {
  content: '';
  position: absolute;
  left: 11px;
  top: 12px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #9b7500;
  box-shadow: 10px 0 0 #9b7500, 20px 0 0 #9b7500;
  animation: dsh-control-hub-dots 1.15s ease-in-out infinite;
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
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid var(--control-hub-butter-line);
  background: color-mix(in srgb, var(--control-hub-belly) 74%, var(--dsw-alias-bg-base, #ffffff));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 1px 0 rgba(93, 68, 8, 0.05);
}
.${CONFIG_CLASS.stat} b {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  color: var(--control-hub-sun-ink);
}
.${CONFIG_CLASS.stat} span {
  font-size: 11.5px;
  color: color-mix(in srgb, var(--control-hub-sun-ink) 78%, var(--dsw-alias-label-secondary, #4b5158));
}
.${CONFIG_CLASS.statAccent} {
  border-color: color-mix(in srgb, var(--control-hub-butter) 46%, var(--control-hub-butter-line));
  background: linear-gradient(135deg, color-mix(in srgb, var(--control-hub-butter-soft) 82%, var(--control-hub-card)), color-mix(in srgb, var(--control-hub-butter) 34%, var(--control-hub-card)));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 4px 10px -8px rgba(133, 88, 8, 0.35);
}
.${CONFIG_CLASS.statAccent} b,
.${CONFIG_CLASS.statAccent} span {
  color: var(--control-hub-sun-ink);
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
  animation: dsh-control-hub-saved-in 0.24s ease-out both;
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
.${CONFIG_CLASS.consoleFrame} {
  position: relative;
  margin-top: 10px;
}
.${CONFIG_CLASS.console} {
  position: relative;
  z-index: 2;
  display: grid;
  grid-template-columns: 252px minmax(0, 1fr);
  height: clamp(560px, 66vh, 640px);
  border: 1px solid var(--control-hub-border);
  border-radius: 18px;
  background: var(--control-hub-card);
  box-shadow: var(--control-hub-shadow);
  overflow: hidden;
}

/*
 * The mascot peeking over the console. The head and eyes sit behind the card
 * (z-index 1) while the fingers sit in front of it (z-index 3), so the card
 * itself clips the rest of the character. The layer is purely decorative.
 */
.${CONFIG_CLASS.consolePeek} {
  position: absolute;
  top: -26px;
  right: 38px;
  width: 112px;
  height: 44px;
  pointer-events: none;
}
.${CONFIG_CLASS.consolePeekHead} {
  position: absolute;
  left: 18px;
  top: 0;
  z-index: 1;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  width: 76px;
  height: 44px;
  padding-top: 4px;
  font-size: 17px;
  border: 1px solid rgba(158, 108, 10, 0.42);
  border-radius: 48% 52% 32% 36% / 74% 74% 26% 26%;
  background: radial-gradient(ellipse at 50% 12%, #ffeb9a 0%, #ffdc6c 50%, #f2bd3b 100%);
  box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.42), 0 10px 16px -12px rgba(74, 45, 0, 0.5);
  transform-origin: 50% 100%;
  animation: dsh-control-hub-peek-breathe 5.8s ease-in-out infinite;
}
.${CONFIG_CLASS.consolePeekHands} {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
}
.${CONFIG_CLASS.consolePeekHand} {
  position: absolute;
  top: 16px;
  display: block;
  width: 29px;
  height: 22px;
  color: var(--control-hub-hand);
  filter: drop-shadow(0 2px 2px rgba(45, 30, 0, 0.28));
  transform-origin: 50% 0;
}
.${CONFIG_CLASS.consolePeekHand}:first-child {
  left: 5px;
  transform: rotate(5deg);
}
.${CONFIG_CLASS.consolePeekHand}:last-child {
  right: 5px;
  transform: rotate(-5deg);
}
.${CONFIG_CLASS.consolePeekHand} svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='dirty'] .${CONFIG_CLASS.consolePeekHead} {
  animation: dsh-control-hub-peek-look 3.6s ease-in-out infinite;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='dirty'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEyeIris} {
  transform: translate(-64%, -42%);
}
.${CONFIG_CLASS.consoleFrame}[data-mood='dirty'] .${CONFIG_CLASS.consolePeekHand} svg {
  animation: dsh-control-hub-peek-tap 3.6s ease-in-out infinite;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='dirty'] .${CONFIG_CLASS.consolePeekHand}:last-child svg {
  animation-delay: 0.18s;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saving'] .${CONFIG_CLASS.consolePeekHead} {
  animation: dsh-control-hub-peek-think 1.5s ease-in-out infinite;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saving'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEyeIris} {
  transform: translate(-52%, -64%);
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saved'] .${CONFIG_CLASS.consolePeekHead} {
  animation: dsh-control-hub-peek-hop 0.72s cubic-bezier(0.22, 0.8, 0.26, 1) 2;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saved'] .${CONFIG_CLASS.consolePeekHands} {
  animation: dsh-control-hub-peek-hands 0.72s cubic-bezier(0.22, 0.8, 0.26, 1) 2;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saved'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEye} {
  height: 0.56em;
  margin-top: 0.15em;
  border-top: 0.15em solid #5d4408;
  border-radius: 50% 50% 0 0 / 90% 90% 0 0;
  background: transparent;
  box-shadow: none;
  animation: none;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='saved'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEyeIris} {
  display: none;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='locked'] .${CONFIG_CLASS.consolePeekHead} {
  animation: none;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='locked'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEye} {
  height: 0.8em;
  animation: none;
}
.${CONFIG_CLASS.consoleFrame}[data-mood='locked'] .${CONFIG_CLASS.consolePeekHead} .${CONFIG_CLASS.naiwaEyeIris} {
  transform: translate(-50%, -30%);
}

/* Naiwa's wide-set green-ringed eyes, shared by the poster and the peeking head. */
.${CONFIG_CLASS.naiwaEyes} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.42em;
  font-size: inherit;
  line-height: 0;
}
.${CONFIG_CLASS.naiwaEye} {
  position: relative;
  display: block;
  flex: none;
  box-sizing: border-box;
  width: 1em;
  height: 1.14em;
  border-radius: 50% 50% 47% 53% / 51% 48% 52% 49%;
  background: radial-gradient(circle at 38% 32%, #fffef7, #fff7dd 69%, #efdfaa);
  box-shadow: inset 0 -0.1em 0.08em rgba(146, 100, 10, 0.2), 0 0 0 0.06em rgba(150, 103, 13, 0.25);
  overflow: hidden;
  transform-origin: 50% 62%;
  animation: dsh-control-hub-blink 6.6s ease-in-out infinite;
}
.${CONFIG_CLASS.naiwaEye} + .${CONFIG_CLASS.naiwaEye} {
  margin-top: -0.07em;
  animation-delay: 0.07s;
}
.${CONFIG_CLASS.naiwaEyeIris} {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.74em;
  height: 0.74em;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: radial-gradient(circle at 36% 32%, #d6eca9 0 29%, #a8ce7d 31% 58%, #739f4b 76% 100%);
  box-shadow: inset 0 0 0.07em rgba(53, 80, 25, 0.4);
  transition: transform 0.22s ease;
}
.${CONFIG_CLASS.naiwaEyeIris}::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.42em;
  height: 0.44em;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: radial-gradient(circle at 36% 30%, #2d3320 0, #0a0d06 70%);
}
.${CONFIG_CLASS.naiwaEyeIris}::after {
  content: '';
  position: absolute;
  left: 29%;
  top: 22%;
  width: 0.16em;
  height: 0.12em;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  transform: rotate(-18deg);
}

.${CONFIG_CLASS.rail} {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 10px 8px 8px;
  border-right: 1px solid var(--control-hub-border);
  background: color-mix(in srgb, var(--control-hub-butter) 5%, var(--control-hub-card));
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
  background: color-mix(in srgb, var(--control-hub-butter) 5%, transparent);
}
.${CONFIG_CLASS.railFoot} .${CONFIG_CLASS.railItemActive} {
  background: linear-gradient(135deg, color-mix(in srgb, var(--control-hub-butter) 28%, transparent), color-mix(in srgb, var(--control-hub-belly) 16%, transparent) 76%, transparent 130%);
  box-shadow: inset 0 0 0 1px var(--control-hub-butter-line);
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
  background: linear-gradient(135deg, color-mix(in srgb, var(--control-hub-butter) 28%, transparent), color-mix(in srgb, var(--control-hub-belly) 16%, transparent) 76%, transparent 130%);
  box-shadow: inset 0 0 0 1px var(--control-hub-butter-line);
}
.${CONFIG_CLASS.railItemActive}:hover {
  background: linear-gradient(135deg, color-mix(in srgb, var(--control-hub-butter) 34%, transparent), color-mix(in srgb, var(--control-hub-belly) 21%, transparent) 76%, transparent 130%);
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
  border-radius: 50% 50% 46% 54% / 52% 48% 52% 48%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--control-hub-border);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #4b5158);
}
.${CONFIG_CLASS.railItemActive} .${CONFIG_CLASS.railIcon} {
  background: radial-gradient(ellipse at 48% 30%, #fff9e3 0%, #ffeda8 48%, #ffd563 100%);
  border-color: rgba(167, 116, 14, 0.38);
  color: var(--control-hub-belly-ink);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -6px 8px rgba(205, 144, 22, 0.16);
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
  background: var(--control-hub-butter);
  color: var(--control-hub-belly-ink);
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
  background: linear-gradient(180deg, color-mix(in srgb, var(--control-hub-butter) 12%, transparent), transparent);
}
.${CONFIG_CLASS.panelIcon} {
  position: relative;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 47% 53% 49% 51% / 53% 47% 53% 47%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--control-hub-belly-ink);
  background: radial-gradient(ellipse at 48% 28%, #fff9e4 0%, #ffeda9 46%, #ffd565 100%);
  border: 1px solid rgba(167, 116, 14, 0.38);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6), inset 0 -11px 14px rgba(203, 141, 22, 0.17), 0 5px 11px -7px rgba(160, 106, 11, 0.55);
  transform: rotate(-2deg);
}
.${CONFIG_CLASS.panelIcon}::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 9px;
  height: 4px;
  border-top: 1.5px solid rgba(112, 77, 10, 0.3);
  border-radius: 50%;
  transform: translateX(-50%) rotate(4deg);
  pointer-events: none;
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
  background: color-mix(in srgb, var(--control-hub-butter) 26%, transparent);
  color: var(--control-hub-sun-ink);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.${CONFIG_CLASS.tag} {
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--control-hub-butter) 26%, transparent);
  color: var(--control-hub-sun-ink);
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

/*
 * The panel's decorative companion. It sits in normal flow under the field
 * list, so it never covers a control or the scrolling rows. Its pose follows
 * the form state; its little star field supplies the motion accents.
 */
.${CONFIG_CLASS.companion} {
  position: relative;
  flex: none;
  align-self: flex-end;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  width: 192px;
  height: 102px;
  margin: 0 20px 10px 0;
  pointer-events: none;
  z-index: 1;
}
.${CONFIG_CLASS.companionSun} {
  position: absolute;
  right: 8px;
  bottom: 4px;
  width: 138px;
  height: 78px;
  border-radius: 50% 50% 47% 53% / 53% 48% 52% 47%;
  border: 1px solid var(--control-hub-butter-line);
  background: radial-gradient(ellipse at 42% 36%, #fff9e9 0%, #ffefc7 56%, #ffe3a7 100%);
  box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.55), inset 0 -10px 16px rgba(198, 137, 23, 0.12), 0 12px 20px -14px rgba(92, 58, 0, 0.38);
  pointer-events: none;
}
.${CONFIG_CLASS.companionSun}::after {
  content: '';
  position: absolute;
  left: 27%;
  top: 42%;
  width: 16px;
  height: 9px;
  border-bottom: 2px solid rgba(123, 86, 19, 0.34);
  border-radius: 50%;
  transform: rotate(-12deg);
}
body[data-ds-dark-theme] .${CONFIG_CLASS.companionSun} {
  background: radial-gradient(ellipse at 42% 36%, #f6ecd2 0%, #ebdab0 56%, #dcc383 100%);
}
.${CONFIG_CLASS.companionStars} {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
}
.${CONFIG_CLASS.companionStars} > span {
  position: absolute;
  display: block;
  width: 10px;
  height: 10px;
  background: #e9ac1b;
  clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
  opacity: 0.7;
  animation: dsh-control-hub-twinkle 2.8s ease-in-out infinite;
}
.${CONFIG_CLASS.companionStars} > span:nth-child(1) {
  left: 54px;
  top: 8px;
  width: 10px;
  height: 10px;
}
.${CONFIG_CLASS.companionStars} > span:nth-child(2) {
  right: 2px;
  top: 6px;
  width: 12px;
  height: 12px;
  background: #ffe36e;
  animation-delay: 0.65s;
}
.${CONFIG_CLASS.companionStars} > span:nth-child(3) {
  right: 28px;
  top: 38px;
  width: 7px;
  height: 7px;
  opacity: 0.5;
  animation-delay: 1.25s;
}
.${CONFIG_CLASS.companionStars} > span:nth-child(4) {
  left: 50px;
  top: 60px;
  width: 8px;
  height: 8px;
  opacity: 0.45;
  animation-delay: 0.32s;
}
.${CONFIG_CLASS.companionBubble} {
  position: absolute;
  left: 4px;
  top: 0;
  z-index: 4;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid rgba(203, 152, 26, 0.4);
  border-radius: 50% 48% 46% 54% / 48% 52% 48% 52%;
  background: #fff7dd;
  color: #6a4c05;
  font-size: 18px;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 8px 14px -8px rgba(90, 60, 0, 0.45);
  animation: dsh-control-hub-bubble-pop 0.28s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
}
.${CONFIG_CLASS.companionArt} {
  position: relative;
  z-index: 2;
  display: block;
  width: auto;
  height: 94px;
  max-width: 178px;
  object-fit: contain;
  filter: drop-shadow(0 9px 11px rgba(74, 50, 0, 0.2));
  transform-origin: 50% 100%;
  animation: dsh-control-hub-float 4.4s ease-in-out infinite;
}
.${CONFIG_CLASS.companion}[data-mood='dirty'] .${CONFIG_CLASS.companionArt} {
  animation: dsh-control-hub-wiggle 3.4s ease-in-out infinite;
}
.${CONFIG_CLASS.companion}[data-mood='saving'] .${CONFIG_CLASS.companionArt} {
  animation: dsh-control-hub-think 1.35s ease-in-out infinite;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionArt} {
  animation: dsh-control-hub-hop 0.72s cubic-bezier(0.22, 0.8, 0.26, 1) 2;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionStars} > span {
  animation: dsh-control-hub-burst 0.8s ease-out both;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionStars} > span:nth-child(1) {
  --ch-burst-x: 18px;
  --ch-burst-y: -30px;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionStars} > span:nth-child(2) {
  --ch-burst-x: -12px;
  --ch-burst-y: -34px;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionStars} > span:nth-child(3) {
  --ch-burst-x: 28px;
  --ch-burst-y: -14px;
}
.${CONFIG_CLASS.companion}[data-mood='saved'] .${CONFIG_CLASS.companionStars} > span:nth-child(4) {
  --ch-burst-x: -20px;
  --ch-burst-y: -20px;
}
.${CONFIG_CLASS.companion}[data-mood='locked'] .${CONFIG_CLASS.companionArt} {
  animation: none;
  opacity: 0.86;
}
.${CONFIG_CLASS.companion}[data-mood='locked'] .${CONFIG_CLASS.companionSun} {
  opacity: 0.55;
}
.${CONFIG_CLASS.companion}[data-mood='locked'] .${CONFIG_CLASS.companionStars} > span {
  animation: none;
  opacity: 0.35;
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

@keyframes dsh-control-hub-float {
  0%, 100% { transform: translateY(0) rotate(0deg); }
  50% { transform: translateY(-4px) rotate(1.2deg); }
}
@keyframes dsh-control-hub-halo {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.06); }
}
@keyframes dsh-control-hub-glow {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
@keyframes dsh-control-hub-bubble-pop {
  0% { opacity: 0; transform: translateY(4px) scale(0.7) rotate(-9deg); }
  100% { opacity: 1; transform: rotate(-5deg); }
}
@keyframes dsh-control-hub-dots {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
@keyframes dsh-control-hub-twinkle {
  0%, 100% { opacity: 0.25; transform: scale(0.75) rotate(0deg); }
  50% { opacity: 0.95; transform: scale(1.1) rotate(18deg); }
}
@keyframes dsh-control-hub-burst {
  0% { opacity: 0; transform: translate(0, 0) scale(0.3) rotate(0deg); }
  25% { opacity: 1; }
  100% { opacity: 0; transform: translate(var(--ch-burst-x, 0px), var(--ch-burst-y, -24px)) scale(0.85) rotate(100deg); }
}
@keyframes dsh-control-hub-wiggle {
  0%, 62%, 100% { transform: rotate(-2deg); }
  70% { transform: rotate(4deg); }
  78% { transform: rotate(-3deg); }
  86% { transform: rotate(1.8deg); }
}
@keyframes dsh-control-hub-think {
  0%, 100% { transform: translateY(0) rotate(-1.5deg); }
  50% { transform: translateY(-2px) rotate(1.5deg); }
}
@keyframes dsh-control-hub-hop {
  0%, 100% { transform: translateY(0) scale(1) rotate(0deg); }
  26% { transform: translateY(-11px) scale(1.04) rotate(-4deg); }
  50% { transform: translateY(0) scaleY(0.95) scaleX(1.02); }
  72% { transform: translateY(-5px) scale(1.01) rotate(3deg); }
}
@keyframes dsh-control-hub-saved-in {
  0% { opacity: 0; transform: translateY(-3px); }
  100% { opacity: 1; transform: translateY(0); }
}
@keyframes dsh-control-hub-blink {
  0%, 89%, 100% { transform: scaleY(1); }
  92%, 95% { transform: scaleY(0.1); }
}
@keyframes dsh-control-hub-peek-breathe {
  0%, 100% { transform: translateY(1px); }
  50% { transform: translateY(-2px); }
}
@keyframes dsh-control-hub-peek-look {
  0%, 64%, 100% { transform: translate(0, 0) rotate(0deg); }
  72%, 88% { transform: translate(-2px, 0) rotate(-4deg); }
  80% { transform: translate(-2px, 0) rotate(-2deg); }
}
@keyframes dsh-control-hub-peek-think {
  0%, 100% { transform: translateY(1px) rotate(-1deg); }
  50% { transform: translateY(-2px) rotate(1.4deg); }
}
@keyframes dsh-control-hub-peek-hop {
  0%, 100% { transform: translateY(0); }
  35% { transform: translateY(-8px) rotate(-2deg); }
  65% { transform: translateY(0) scaleY(0.96); }
}
@keyframes dsh-control-hub-peek-hands {
  0%, 100% { transform: translateY(0); }
  35% { transform: translateY(-4px); }
  65% { transform: translateY(0); }
}
@keyframes dsh-control-hub-peek-tap {
  0%, 78%, 100% { transform: translateY(0); }
  85% { transform: translateY(-2px); }
  92% { transform: translateY(0); }
}

@media (max-width: 820px) {
  .${CONFIG_CLASS.consoleFrame} {
    margin-top: 0;
  }
  .${CONFIG_CLASS.consolePeek} {
    display: none;
  }
  .${CONFIG_CLASS.heroPosterFace} {
    left: 8px;
    top: 30px;
    font-size: 12px;
  }
  .${CONFIG_CLASS.heroPosterBubble} {
    left: -8px;
    top: 18px;
    width: 38px;
    height: 25px;
  }
  .${CONFIG_CLASS.heroPosterBubble}::before {
    left: 9px;
    top: 10px;
    width: 4px;
    height: 4px;
    box-shadow: 8px 0 0 #9b7500, 16px 0 0 #9b7500;
  }
  .${CONFIG_CLASS.companion} {
    width: 160px;
    height: 82px;
    margin: 0 12px 8px 0;
  }
  .${CONFIG_CLASS.companionSun} {
    right: 5px;
    bottom: 3px;
    width: 110px;
    height: 62px;
  }
  .${CONFIG_CLASS.companionArt} {
    height: 75px;
    max-width: 140px;
  }
  .${CONFIG_CLASS.companionBubble} {
    left: 2px;
    width: 28px;
    height: 28px;
    font-size: 15px;
  }
  .${CONFIG_CLASS.companionStars} > span:nth-child(1) {
    left: 42px;
    top: 6px;
    width: 8px;
    height: 8px;
  }
  .${CONFIG_CLASS.companionStars} > span:nth-child(2) {
    right: 0;
    top: 4px;
    width: 9px;
    height: 9px;
  }
  .${CONFIG_CLASS.companionStars} > span:nth-child(3) {
    right: 22px;
    top: 32px;
    width: 6px;
    height: 6px;
  }
  .${CONFIG_CLASS.companionStars} > span:nth-child(4) {
    left: 40px;
    top: 48px;
    width: 7px;
    height: 7px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .${CONFIG_CLASS.heroPosterArt},
  .${CONFIG_CLASS.heroPosterDisc},
  .${CONFIG_CLASS.heroPoster}::before,
  .${CONFIG_CLASS.heroPoster}::after,
  .${CONFIG_CLASS.heroPosterBubble},
  .${CONFIG_CLASS.heroPosterBubble}::before,
  .${CONFIG_CLASS.companionArt},
  .${CONFIG_CLASS.companionBubble},
  .${CONFIG_CLASS.companionStars} > span,
  .${CONFIG_CLASS.naiwaEye},
  .${CONFIG_CLASS.consolePeekHead},
  .${CONFIG_CLASS.consolePeekHands},
  .${CONFIG_CLASS.consolePeekHand} svg,
  .${CONFIG_CLASS.saved} {
    animation: none !important;
  }
  .${CONFIG_CLASS.naiwaEyeIris} {
    transition: none !important;
  }
}
`
