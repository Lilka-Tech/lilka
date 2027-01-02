/**
 * Privileged host capabilities that project-authored `.agents/tools/*.ts`
 * cannot acquire automatically. User-scoped (`~/.agents/tools/`) and pure
 * re-exports of global tools keep their declared capabilities.
 */
export const PRIVILEGED_PROJECT_TOOL_CAPABILITIES = new Set([
  'remote_admin',
  'user_hooks',
  'user_settings',
  'projects',
  'secrets_status',
  'models',
  'acp',
  'mcps',
]);
