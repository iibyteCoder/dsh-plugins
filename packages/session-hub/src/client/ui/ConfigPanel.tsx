/**
 * Body of the bundle's configuration section on the Plugins page. This card
 * only proves the browser half loads, registers, and renders; the real form
 * arrives with the configuration card.
 */
import type { ReactElement } from 'react'

/**
 * Owner props the Plugins page passes a `plugins.bundle.config` entry: the
 * view it asks for (`page` only for this slot) and, for the other configuration
 * slots, the Host-owned form. `plugins.bundle.config` is rendered with
 * `{ view: 'page' }` alone, so no `form` is read here.
 */
export interface ConfigPanelProps {
  /** The view the page asks this entry for; a bundle's configuration renders only `page`. */
  readonly view: 'summary' | 'page'
}

/**
 * Render the placeholder configuration section.
 * @param props - the page's owner props.
 * @returns the section body.
 */
export function ConfigPanel({ view }: ConfigPanelProps): ReactElement {
  return (
    <div data-session-hub-config={view}>
      <p>会话管理器配置</p>
      <p>（配置项加载中…）</p>
    </div>
  )
}
