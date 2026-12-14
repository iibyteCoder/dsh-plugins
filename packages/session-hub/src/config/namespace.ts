/**
 * The plugin's settings namespace.
 *
 * The settings service keys its descriptors by the *profile entry id* — the
 * `id:` a profile writes for this plugin in `cordis.patch.yml`, not the package
 * name — so a client page that reads or writes this plugin's live config needs
 * that exact string. It is therefore a constant here, next to the code it
 * identifies, instead of a literal repeated in every caller.
 *
 * The value must stay equal to the entry id in `cordis.patch.yml`; a test reads
 * the patch file and fails when the two drift apart.
 */
export const CONFIG_NAMESPACE = 'tool-session-hub'
