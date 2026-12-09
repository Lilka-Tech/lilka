/**
 * `.agents` is the source of truth for hook definitions. An explicit
 * `LILKA_HOOKS_FILE_SOURCE=false` keeps reading the SQLite projection (escape
 * hatch for environments without a project workspace during the transition).
 */
export function useFileHookSource(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LILKA_HOOKS_FILE_SOURCE !== 'false';
}
