/**
 * The bundle's configuration section on the Plugins page.
 *
 * Structure, from the outside in:
 *
 * ```
 * ConfigPanel        owner props + the gateway the entry injects
 * ├─ summary view    one line, for slots that ask for it
 * ├─ no gateway      the unavailable line (a deployment without settings)
 * └─ ConfigSection   the form: header, groups, notice bar
 *    ├─ header       title · "N 项未保存" · subtitle · 重置全部 · 保存
 *    ├─ ConfigGroup  × 11 (ten tool policies + the plugin-wide knobs)
 *    │  └─ FieldControl × its leaves (54 across the page: 47 tool + 7 global)
 *    └─ notice bar   what a failed save means, and the reload that fixes it
 * ```
 *
 * The header is the page's hierarchy: a 16px/600 title with the unsaved marker
 * beside it, a one-sentence subtitle saying what the ten tools' settings do and
 * that saving takes effect immediately, and the action pair on the right — the
 * whole-section reset as the secondary button, save as the one primary button.
 * A read-only document keeps the same header and adds one line of copy above
 * the cards; the notice bar carries the error colour when a save is rejected,
 * conflicts, or fails on the wire.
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
import { CONFIG_CLASS, CONFIG_STYLESHEET } from './styles.js'
import {
  CONFIG_COPY,
  ConfigFrame,
  changeCount,
  configFrame,
  fieldsFor,
  leavesOf,
  saveNotice,
  unsavedLabel,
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

/** Drop every staged edit, keeping the draft map type. */
const CLEAR_ALL = (): ReadonlyMap<string, unknown> => new Map<string, unknown>()

/**
 * Append the section's stylesheet to the document once.
 *
 * A `.css` import is not an option (the build has no CSS pipeline), and a `<style>`
 * element rendered inside the section would be re-created on every remount; one
 * element under a fixed id keeps the rules alive for the life of the page.
 */
function useStylesheet(): void {
  useEffect(() => {
    if (document.getElementById(STYLE_ELEMENT_ID) !== null) return
    const element = document.createElement('style')
    element.id = STYLE_ELEMENT_ID
    element.textContent = CONFIG_STYLESHEET
    document.head.appendChild(element)
  }, [])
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
 * Render the form, its header, and its notice bar.
 * @param props - the gateway.
 * @returns the interactive section.
 */
function ConfigSection({ gateway }: ConfigSectionProps): ReactElement {
  useStylesheet()
  const snapshot = useSyncExternalStore(gateway.subscribe, gateway.snapshot)
  const [draft, setDraft] = useState<ReadonlyMap<string, unknown>>(CLEAR_ALL)
  const [saving, setSaving] = useState(false)
  const [outcome, setOutcome] = useState<SaveOutcome | undefined>(undefined)

  const availability = settingsAvailability(snapshot)
  const frame = configFrame(availability)
  const schema = gateway.schema()
  const groups = useMemo(() => fieldsFor(schema, snapshot), [schema, snapshot])
  const leaves = useMemo(() => leavesOf(groups), [groups])
  const changed = changeCount(leaves, draft)
  const unsaved = unsavedLabel(changed)
  const busy = saving || availability !== SettingsAvailability.Editable
  const notice = outcome === undefined ? undefined : saveNotice(outcome)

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
        ? <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.loading}</p>
        : null}

      {frame === ConfigFrame.Unavailable
        ? (
          <div className={CONFIG_CLASS.header}>
            <div className={CONFIG_CLASS.heading}>
              <h3 className={CONFIG_CLASS.title}>{CONFIG_COPY.title}</h3>
              <p className={CONFIG_CLASS.message} role="status">
                {snapshot.error === undefined
                  ? CONFIG_COPY.unavailable
                  : `${CONFIG_COPY.unavailable}：${snapshot.error}`}
              </p>
            </div>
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
        )
        : null}

      {frame === ConfigFrame.Form
        ? (
          <>
            <div className={CONFIG_CLASS.header}>
              <div className={CONFIG_CLASS.heading}>
                <div className={CONFIG_CLASS.titleRow}>
                  <h3 className={CONFIG_CLASS.title}>{CONFIG_COPY.title}</h3>
                  {unsaved === undefined ? null : <span className={CONFIG_CLASS.meta}>{unsaved}</span>}
                </div>
                <p className={CONFIG_CLASS.subtitle}>{CONFIG_COPY.subtitle}</p>
              </div>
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

            {availability === SettingsAvailability.ReadOnly
              ? <p className={CONFIG_CLASS.readOnly} role="status">{CONFIG_COPY.readOnly}</p>
              : null}

            <ConfigBoundary label={CONFIG_COPY.title}>
              {groups.length === 0
                ? <p className={CONFIG_CLASS.message} role="status">{CONFIG_COPY.empty}</p>
                : (
                  <div className={CONFIG_CLASS.groups}>
                    {groups.map((group) => (
                      <ConfigGroup
                        key={group.id}
                        group={group}
                        draft={draft}
                        disabled={busy}
                        defaultExpanded={false}
                        onFieldChange={editField}
                        onReset={() => { resetGroup(group) }}
                      />
                    ))}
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
