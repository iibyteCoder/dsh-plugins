/**
 * The bundle's configuration section on the Plugins page.
 *
 * Structure, from the outside in:
 *
 * ```
 * ConfigPanel        owner props + the gateway the entry injects
 * ├─ summary view    one line, for slots that ask for it
 * ├─ no gateway      the unavailable line (a deployment without settings)
 * └─ ConfigSection   the console: hero band, tool rail, detail panel, notice
 *    ├─ hero         eyebrow · title · subtitle · stat chips · 重置全部 · 保存
 *    ├─ rail         the 11 groups: icon, title, mono id, change count, enabled dot
 *    ├─ panels       all 11 ConfigGroups stacked in one grid cell; `active` toggles visibility
 *    │  └─ FieldControl × the active group's leaves (54 across the page: 47 tool + 7 global)
 *    └─ notice bar   what a failed save means, and the reload that fixes it
 * ```
 *
 * The page is a small console rather than one long form: the hero band carries
 * the title, the one-sentence subtitle, four stat chips (tools / enabled /
 * unsaved / configurable fields) and the action pair; below it the user picks a
 * group on the left rail and edits that group in the panel on the right. The
 * selection is local UI state — switching groups never changes the draft, which
 * is keyed by field path, so edits staged under one group survive a visit to
 * another.
 *
 * ## Why every panel stays mounted
 *
 * The groups have different field counts and therefore different heights. If
 * only the selected panel were rendered, switching groups would resize the
 * right column and make the page jump under the pointer. All panels are
 * rendered into the same grid cell instead: the cell is as tall as the tallest
 * group at all times, and a switch only flips `data-active` (visibility). The
 * hidden panels are out of the tab order and the accessibility tree.
 *
 * The plugin-wide group (`general`) sits after a hairline at the bottom of the
 * rail and has no enabled dot. A group's rail dot reflects the value its
 * `enabled` switch shows right now (staged wins over in-effect), and its badge
 * carries how many of its fields the draft changes.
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
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react'
import { diffDraft, pathKey, resetGroupPlan, type MutateOp } from '../model/draft.js'
import { GLOBAL_GROUP_ID, type FieldGroup } from '../model/field-model.js'
import type { SettingsGatewayFace } from '../transport/gateway.js'
import {
  SaveOutcomeKind,
  SettingsAvailability,
  settingsAvailability,
  type SaveOutcome,
} from '../transport/settings.js'
import { ConfigBoundary, ConfigGroup } from './ConfigGroup.js'
import { GroupIcon } from './GroupIcon.tsx'
import { CONFIG_CLASS, CONFIG_STYLESHEET } from './styles.js'
import {
  CONFIG_COPY,
  ConfigFrame,
  changeCount,
  configFrame,
  configStats,
  fieldsFor,
  groupDisabled,
  leavesOf,
  saveNotice,
  withoutGroup,
} from './view-model.js'

/** `id` of the injected stylesheet, so a second mount cannot add a duplicate. */
const STYLE_ELEMENT_ID = 'dsh-session-hub-config-stylesheet'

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

/** What one rail item needs. */
interface RailItemProps {
  /** The group the item selects. */
  readonly group: FieldGroup
  /** Staged values keyed by `pathKey`. */
  readonly draft: ReadonlyMap<string, unknown>
  /** Whether this item is the selected one. */
  readonly active: boolean
  /** Select this group. */
  readonly onSelect: (id: string) => void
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

/**
 * Render one rail item: icon, Chinese title, mono id, change badge and enabled
 * dot. The plugin-wide group has no enabled state, so it renders no dot.
 * @param props - the group, the draft, and the select callback.
 * @returns the rail button.
 */
function RailItem({ group, draft, active, onSelect }: RailItemProps): ReactElement {
  const changed = changeCount(group.fields, draft)
  const off = groupDisabled(group, draft)
  const isTool = group.id !== GLOBAL_GROUP_ID
  return (
    <button
      type="button"
      className={active ? `${CONFIG_CLASS.railItem} ${CONFIG_CLASS.railItemActive}` : CONFIG_CLASS.railItem}
      aria-current={active ? 'true' : undefined}
      onClick={() => { onSelect(group.id) }}
    >
      <span className={CONFIG_CLASS.railIcon}>
        <GroupIcon groupId={group.id} size={15} />
      </span>
      <span className={CONFIG_CLASS.railText}>
        <span className={CONFIG_CLASS.railTitle}>{group.title}</span>
        <span className={CONFIG_CLASS.railId}>{group.id}</span>
      </span>
      {changed === 0 ? null : <span className={CONFIG_CLASS.railBadge}>{changed}</span>}
      {isTool
        ? <span className={off ? `${CONFIG_CLASS.railDot} ${CONFIG_CLASS.railDotOff}` : CONFIG_CLASS.railDot} aria-hidden="true" />
        : null}
    </button>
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
 * Render the console, its hero band, the rail, the selected panel and the
 * notice bar.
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
    setSaving(true)
    try {
      const result = await gateway.save(ops, snapshot.revision)
      setOutcome(result)
      if (result.kind === SaveOutcomeKind.Applied) setDraft((current) => clear(current))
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
    setSaving(true)
    try {
      const replaced = await gateway.replaceAll(snapshot.revision)
      const unsetEverything = groups.flatMap((group) => resetGroupPlan(group).ops)
      const result = replaced ?? (unsetEverything.length === 0
        ? undefined
        : await gateway.save(unsetEverything, snapshot.revision))
      setOutcome(result)
      if (result?.kind === SaveOutcomeKind.Applied) setDraft(CLEAR_ALL)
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

  return (
    <div className={CONFIG_CLASS.root} data-session-hub-config={frame}>
      {frame === ConfigFrame.Loading
        ? (
          <header className={CONFIG_CLASS.hero}>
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
              </div>
            </header>

            {availability === SettingsAvailability.ReadOnly
              ? <p className={CONFIG_CLASS.readOnly} role="status">{CONFIG_COPY.readOnly}</p>
              : null}

            <ConfigBoundary label={CONFIG_COPY.title}>
              {selected === undefined
                ? <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.empty}</p>
                : (
                  <div className={CONFIG_CLASS.layout}>
                    <nav className={CONFIG_CLASS.rail} aria-label={CONFIG_COPY.railLabel}>
                      <div className={CONFIG_CLASS.railLabel}>{CONFIG_COPY.railLabel}</div>
                      {groups.map((group) => (
                        <Fragment key={group.id}>
                          {group.id === GLOBAL_GROUP_ID && group !== groups[0]
                            ? <div className={CONFIG_CLASS.railSep} />
                            : null}
                          <RailItem
                            group={group}
                            draft={draft}
                            active={group.id === selected.id}
                            onSelect={setSelectedId}
                          />
                        </Fragment>
                      ))}
                    </nav>
                    {/*
                      Every panel is rendered into the same grid cell; `active`
                      only toggles visibility. The column is therefore as tall
                      as the tallest group at all times and switching tools
                      never changes the page height.
                    */}
                    <div className={CONFIG_CLASS.panels}>
                      {groups.map((group) => (
                        <ConfigGroup
                          key={group.id}
                          group={group}
                          draft={draft}
                          disabled={busy}
                          active={group.id === selected.id}
                          onFieldChange={editField}
                          onReset={() => { resetGroup(group) }}
                        />
                      ))}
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
