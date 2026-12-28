/**
 * The bundle's configuration section on the Plugins page.
 *
 * Structure, from the outside in:
 *
 * ```
 * ConfigPanel        owner props + the gateway the entry injects
 * ├─ summary view    one line, for slots that ask for it
 * ├─ no gateway      the unavailable line (a deployment without settings)
 * └─ ConfigSection   the console page: hero band, console card, notice bar
 *    ├─ hero         eyebrow · title · subtitle · stat chips · 重置全部 · 保存
 *    ├─ console      one fixed-height card, two panes
 *    │  ├─ ToolRail  the nineteen tools in two sections (switch per row) + pinned 全局设置 footer
 *    │  └─ ConfigGroup  the selected group's panel + state companion (only its field list scrolls)
 *    └─ notice bar   what a failed save means, and the reload that fixes it
 * ```
 *
 * The console is what keeps the page still: both panes share one height
 * (`clamp(560px, 66vh, 640px)`), and the right pane's field list scrolls inside
 * the card rather than growing it, so switching tools never changes the page
 * height. Nothing sticks to the viewport — the page scrolls the whole card as
 * one block.
 *
 * The selection is local UI state. Switching groups never changes the draft,
 * which is keyed by field path, so edits staged under one group survive a visit
 * to another; `key={selected.id}` remounts the panel so its field list starts
 * at the top for the new group.
 *
 * ## One control for `enabled`
 *
 * A tool's `enabled` leaf is rendered as the switch on its rail row, not as a
 * field row in the panel (`detailFieldsOf` leaves it out). Toggling that switch
 * and the rail's 全部启用 / 全部停用 bulk actions stage the same leaf through
 * `withAllEnabled`; the hero's "N 已启用" chip and the panel's 已停用 tag both
 * follow the staged value, so the page never shows two different states.
 *
 * ## Why the gateway arrives as a prop
 *
 * `plugins.bundle.config` is rendered with `{ view: 'page' }` and nothing else —
 * no `form`, and no `ctx` (the renderer spreads the owner props over the entry's
 * inject face, and a slot component never sees the context). The form therefore
 * has to be created where the context *is* available, in `entry.tsx`, and handed
 * down; this file must not reach for a service it cannot see.
 *
 * ## The three frames
 *
 * Loading, unavailable, and the form are decided by `settingsAvailability`, not
 * by `snapshot.status`: a deployment without a `settings` service leaves the form
 * at `loading` forever (see `transport/settings.ts`). Read-only is the form with
 * every control disabled plus one line of copy.
 *
 * ## One write per save
 *
 * Edits stage into a draft; the save sends exactly the fields that changed, with
 * the revision the draft was based on. A stale revision is a *notice*, not a
 * silent overwrite: the page says the config moved and offers the reload.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react'
import { diffDraft, pathKey, resetGroupPlan, type MutateOp } from '../model/draft.js'
import type { FieldGroup } from '../model/field-model.js'
import type { SettingsGatewayFace } from '../transport/gateway.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  settingsAvailability,
  type SaveOutcome,
} from '../transport/settings.js'
import { ConfigBoundary, ConfigGroup } from './ConfigGroup.js'
import { ToolRail } from './ToolRail.tsx'
import { CONFIG_CLASS, CONFIG_STYLESHEET } from './styles.js'
import { NaiwaEyes } from './NaiwaEyes.tsx'
import { NaiwaPeek } from './NaiwaPeek.tsx'
import naiwaCurious from '../../../assets/naiwa/curious.webp'
import naiwaLaugh from '../../../assets/naiwa/laugh.webp'
import naiwaStanding from '../../../assets/naiwa/standing.webp'
import {
  companionMood,
  CONFIG_COPY,
  ConfigFrame,
  changeCount,
  configFrame,
  configStats,
  fieldsFor,
  leavesOf,
  saveNotice,
  withAllEnabled,
  withoutGroup,
} from './view-model.js'

/** `id` of the injected stylesheet, so a second mount cannot add a duplicate. */
const STYLE_ELEMENT_ID = 'dsh-control-hub-config-stylesheet'

/** How long the "✓ 已保存" confirmation stays up after a save lands. */
const SAVED_FLASH_MS = 1600

/** What the Plugins page passes this slot entry. */
export interface ConfigPanelProps {
  /** The view the page asks for: a bundle's configuration renders only `page`. */
  readonly view: 'summary' | 'page'
  /**
   * The settings gateway `entry.tsx` built from the plugin context.
   *
   * Required in practice and optional in type: a deployment without a settings
   * service yields no gateway, and that case renders a line instead of throwing.
   */
  readonly gateway?: SettingsGatewayFace | undefined
}

/** What {@link ConfigSection} needs. */
interface ConfigSectionProps {
  /** The gateway built from the plugin context. */
  readonly gateway: SettingsGatewayFace
}

/** Drop every staged edit, keeping the draft map type. */
const CLEAR_ALL = (): ReadonlyMap<string, unknown> => new Map<string, unknown>()

/**
 * Ensure the section's stylesheet is in the document and up to date.
 *
 * A `.css` import is not an option (the build has no CSS pipeline), and a
 * `<style>` element rendered inside the section would be re-created on every
 * remount; one element under a fixed id keeps the rules alive for the life of
 * the page. The element is reused when one is already present, but its text is
 * re-synced from this module on every mount: after a client-HMR module swap
 * the previous build's `<style>` is still in the head, and leaving it in place
 * would style the new markup with a stale stylesheet.
 */
function useStylesheet(): void {
  useEffect(() => {
    let element = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null
    if (element === null) {
      element = document.createElement('style')
      element.id = STYLE_ELEMENT_ID
      document.head.appendChild(element)
    }
    if (element.textContent !== CONFIG_STYLESHEET) element.textContent = CONFIG_STYLESHEET
  }, [])
}

/** The three pose keys the hero poster can show. */
type HeroPose = 'laugh' | 'curious' | 'standing'

/** What one hero poster needs. */
interface HeroPosterProps {
  /** Which pose to show for the current frame. */
  readonly pose: HeroPose
}

/** The artwork for each hero frame. */
const HERO_ART: Readonly<Record<HeroPose, string>> = {
  laugh: naiwaLaugh,
  curious: naiwaCurious,
  standing: naiwaStanding,
}

/**
 * The decorative Naiwa poster that sits behind the right side of the hero.
 * It is hidden from assistive tech: it carries no information the page needs.
 * The pose follows the frame: curious while loading, standing when unavailable
 * and the belly laugh once the form is up.
 * @param props - which pose to show.
 * @returns the poster layer.
 */
function HeroPoster({ pose }: HeroPosterProps): ReactElement {
  return (
    <div className={CONFIG_CLASS.heroPoster} data-pose={pose} aria-hidden="true">
      <span className={CONFIG_CLASS.heroPosterDisc} />
      {pose === 'laugh'
        ? <span className={CONFIG_CLASS.heroPosterFace}><NaiwaEyes /></span>
        : null}
      {pose === 'curious' ? <span className={CONFIG_CLASS.heroPosterBubble} /> : null}
      <img
        key={pose}
        className={CONFIG_CLASS.heroPosterArt}
        src={HERO_ART[pose]}
        alt=""
        draggable={false}
      />
    </div>
  )
}

/**
 * Render the configuration section the page asks for.
 * @param props - the view and the injected gateway.
 * @returns the section.
 */
export function ConfigPanel(props: ConfigPanelProps): ReactElement {
  if (props.view === 'summary') return <p className={CONFIG_CLASS.message}>{CONFIG_COPY.summary}</p>
  const gateway = props.gateway
  if (gateway === undefined) {
    return <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.unavailable}</p>
  }
  return <ConfigSection gateway={gateway} />
}

/**
 * Render the console page: hero band, the rail + panel card, and the notice bar.
 * @param props - the gateway.
 * @returns the interactive section.
 */
function ConfigSection({ gateway }: ConfigSectionProps): ReactElement {
  useStylesheet()
  const snapshot = useSyncExternalStore(gateway.subscribe, gateway.snapshot)
  const [draft, setDraft] = useState<ReadonlyMap<string, unknown>>(CLEAR_ALL)
  const [saving, setSaving] = useState(false)
  const [outcome, setOutcome] = useState<SaveOutcome | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [saved, setSaved] = useState(false)

  const availability = settingsAvailability(snapshot)
  const frame = configFrame(availability)
  const schema = gateway.schema()
  const groups = useMemo(() => fieldsFor(schema, snapshot), [schema, snapshot])
  const leaves = useMemo(() => leavesOf(groups), [groups])
  const changed = changeCount(leaves, draft)
  const busy = saving || availability !== SettingsAvailability.Editable
  const notice = outcome === undefined ? undefined : saveNotice(outcome)
  const stats = useMemo(() => configStats(groups, draft), [groups, draft])
  const selected = groups.find((group) => group.id === selectedId) ?? groups[0]
  const companion = companionMood({
    saving,
    saved,
    changed,
    editable: availability === SettingsAvailability.Editable,
  })

  /** Hide the "✓ 已保存" confirmation a moment after it appeared. */
  useEffect(() => {
    if (!saved) return undefined
    const timer = window.setTimeout(() => { setSaved(false) }, SAVED_FLASH_MS)
    return () => { window.clearTimeout(timer) }
  }, [saved])

  /**
   * Send one batch of ops and fold its outcome back into the page.
   * @param ops - the batch to save.
   * @param clear - how the draft looks after a save that landed.
   */
  const submit = async (
    ops: readonly MutateOp[],
    clear: (current: ReadonlyMap<string, unknown>) => ReadonlyMap<string, unknown>,
  ): Promise<void> => {
    if (ops.length === 0) return
    setSaved(false)
    setSaving(true)
    try {
      const result = await gateway.save(ops, snapshot.revision)
      setOutcome(result)
      if (result.kind === SaveOutcomeKind.Applied) {
        setDraft((current) => clear(current))
        setSaved(true)
      }
    } catch (error) {
      setOutcome({ kind: SaveOutcomeKind.TransportFailed, message: String(error) })
    } finally {
      setSaving(false)
    }
  }

  /** Save every staged edit, then drop the draft. */
  const saveEdits = (): void => {
    void submit(diffDraft(leaves, draft).ops, CLEAR_ALL)
  }

  /**
   * Reset one group's section.
   * @param group - the group whose fields are unset.
   */
  const resetGroup = (group: FieldGroup): void => {
    void submit(resetGroupPlan(group).ops, (current) => withoutGroup(current, group))
  }

  /**
   * Reset the whole section: one `replace` call when the Host offers it, the
   * equivalent unset batch otherwise.
   *
   * Only the leaves the page rendered take part: a field hidden by the
   * per-tool table is one its tool never reads, so leaving its stored value
   * alone cannot change behaviour.
   */
  const resetAll = async (): Promise<void> => {
    setSaved(false)
    setSaving(true)
    try {
      const replaced = await gateway.replaceAll(snapshot.revision)
      const unsetEverything = groups.flatMap((group) => resetGroupPlan(group).ops)
      const result = replaced ?? (unsetEverything.length === 0
        ? undefined
        : await gateway.save(unsetEverything, snapshot.revision))
      setOutcome(result)
      if (result?.kind === SaveOutcomeKind.Applied) {
        setDraft(CLEAR_ALL)
        setSaved(true)
      }
    } catch (error) {
      setOutcome({ kind: SaveOutcomeKind.TransportFailed, message: String(error) })
    } finally {
      setSaving(false)
    }
  }

  /**
   * Stage one field's value.
   * @param path - the field's path from the namespace section root.
   * @param value - the value the control reported.
   */
  const editField = (path: readonly string[], value: unknown): void => {
    setDraft((current) => {
      const next = new Map(current)
      next.set(pathKey(path), value)
      return next
    })
  }

  /**
   * Stage `enabled` for every tool: the rail's 全部启用 / 全部停用.
   * @param enabled - the value to stage for each tool's `enabled` leaf.
   */
  const setAllEnabled = (enabled: boolean): void => {
    setDraft((current) => withAllEnabled(groups, current, enabled))
  }

  return (
    <div className={CONFIG_CLASS.root} data-control-hub-config={frame}>
      {frame === ConfigFrame.Loading
        ? (
          <header className={CONFIG_CLASS.hero}>
            <HeroPoster pose="curious" />
            <div className={CONFIG_CLASS.heroMain}>
              <div className={CONFIG_CLASS.eyebrow}>{CONFIG_COPY.eyebrow}</div>
              <h3 className={CONFIG_CLASS.title}>{CONFIG_COPY.title}</h3>
              <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.loading}</p>
            </div>
          </header>
        )
        : null}

      {frame === ConfigFrame.Unavailable
        ? (
          <header className={CONFIG_CLASS.hero}>
            <HeroPoster pose="standing" />
            <div className={CONFIG_CLASS.heroMain}>
              <div className={CONFIG_CLASS.eyebrow}>{CONFIG_COPY.eyebrow}</div>
              <h3 className={CONFIG_CLASS.title}>{CONFIG_COPY.title}</h3>
              <p className={CONFIG_CLASS.message} role="status">
                {snapshot.error === undefined
                  ? CONFIG_COPY.unavailable
                  : `${CONFIG_COPY.unavailable}：${snapshot.error}`}
              </p>
            </div>
            <div className={CONFIG_CLASS.heroActions}>
              <div className={CONFIG_CLASS.actions}>
                <button
                  type="button"
                  className={CONFIG_CLASS.button}
                  onClick={() => { gateway.reload() }}
                >
                  {CONFIG_COPY.reload}
                </button>
              </div>
            </div>
          </header>
        )
        : null}

      {frame === ConfigFrame.Form
        ? (
          <>
            <header className={CONFIG_CLASS.hero}>
              <HeroPoster pose="laugh" />
              <div className={CONFIG_CLASS.heroMain}>
                <div className={CONFIG_CLASS.eyebrow}>{CONFIG_COPY.eyebrow}</div>
                <h3 className={CONFIG_CLASS.title}>{CONFIG_COPY.title}</h3>
                <p className={CONFIG_CLASS.subtitle}>{CONFIG_COPY.subtitle}</p>
                <div className={CONFIG_CLASS.stats}>
                  <span className={`${CONFIG_CLASS.stat} ${CONFIG_CLASS.statAccent}`}>
                    <b>{stats.tools}</b>
                    <span>{CONFIG_COPY.statTools}</span>
                  </span>
                  <span className={CONFIG_CLASS.stat}>
                    <b>{stats.enabled}</b>
                    <span>{CONFIG_COPY.statEnabled}</span>
                  </span>
                  <span className={changed === 0 ? CONFIG_CLASS.stat : `${CONFIG_CLASS.stat} ${CONFIG_CLASS.statAccent}`}>
                    <b>{changed}</b>
                    <span>{CONFIG_COPY.statUnsaved}</span>
                  </span>
                  <span className={CONFIG_CLASS.stat}>
                    <b>{stats.fields}</b>
                    <span>{CONFIG_COPY.statFields}</span>
                  </span>
                </div>
              </div>
              <div className={CONFIG_CLASS.heroActions}>
                <div className={CONFIG_CLASS.actions}>
                  <button
                    type="button"
                    className={CONFIG_CLASS.button}
                    disabled={busy}
                    onClick={() => { void resetAll() }}
                  >
                    {CONFIG_COPY.resetAll}
                  </button>
                  <button
                    type="button"
                    className={`${CONFIG_CLASS.button} ${CONFIG_CLASS.buttonPrimary}`}
                    disabled={busy || changed === 0}
                    onClick={saveEdits}
                  >
                    {saving ? CONFIG_COPY.saving : CONFIG_COPY.save}
                  </button>
                </div>
                {saved ? <span className={CONFIG_CLASS.saved} role="status">{CONFIG_COPY.saved}</span> : null}
              </div>
            </header>

            {availability === SettingsAvailability.ReadOnly
              ? <p className={CONFIG_CLASS.readOnly} role="status">{CONFIG_COPY.readOnly}</p>
              : null}

            <ConfigBoundary label={CONFIG_COPY.title}>
              {selected === undefined
                ? <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.empty}</p>
                : (
                  <div className={CONFIG_CLASS.consoleFrame} data-mood={companion}>
                    <NaiwaPeek />
                    <div className={CONFIG_CLASS.console}>
                      <ToolRail
                        groups={groups}
                        selectedId={selected.id}
                        draft={draft}
                        disabled={busy}
                        onSelect={setSelectedId}
                        onEnabledChange={editField}
                        onSetAllEnabled={setAllEnabled}
                      />
                      <ConfigGroup
                        key={selected.id}
                        group={selected}
                        draft={draft}
                        disabled={busy}
                        onFieldChange={editField}
                        onReset={() => { resetGroup(selected) }}
                        companion={companion}
                      />
                    </div>
                  </div>
                )}
            </ConfigBoundary>

            {notice === undefined
              ? null
              : (
                <div className={CONFIG_CLASS.noticeBar}>
                  <p className={CONFIG_CLASS.notice} role="alert">{notice}</p>
                  <div className={CONFIG_CLASS.actions}>
                    <button
                      type="button"
                      className={CONFIG_CLASS.button}
                      onClick={() => { gateway.reload() }}
                    >
                      {CONFIG_COPY.reload}
                    </button>
                  </div>
                </div>
              )}
          </>
        )
        : null}
    </div>
  )
}
