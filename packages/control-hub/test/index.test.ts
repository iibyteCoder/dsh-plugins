/**
 * Aggregate test entry.
 *
 * `pnpm test` runs this one file with `tsx --test`; each imported module
 * registers its own `describe` suite (and its own temporary `DSH_HOME`).
 * The `.js` specifiers are the NodeNext spelling of the sibling `.ts` files.
 */
import './config.test.js'
import './live-config.test.js'
import './format.test.js'
import './owner-index.test.js'
import './patch.test.js'
import './plugin.test.js'
import './list.test.js'
import './status.test.js'
import './workspace-attribution.test.js'
import './workspace-selector.test.js'
import './workspace-tools.test.js'
import './get.test.js'
import './create.test.js'
import './manage.test.js'
import './workspace-move.test.js'
import './send.test.js'
import './search.test.js'
import './schema.test.js'
import './tool-definition.test.js'
import './change-tools.test.js'
import './service-access.test.js'
import './permission.test.js'
import './session-changes.test.js'
import './module-boundaries.test.js'
import './type-conventions.test.js'
import './client/schema-tree.test.js'
import './client/field-model.test.js'
import './client/draft.test.js'
import './client/settings-gateway.test.js'
import './client/gateway.test.js'
import './client/host.test.js'
import './client/view-model.test.js'
