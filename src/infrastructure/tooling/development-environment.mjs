import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

function canonical(candidate) {
  if (existsSync(candidate)) return realpathSync(candidate);
  const parent = path.dirname(candidate);
  return parent === candidate ? candidate : path.join(canonical(parent), path.basename(candidate));
}

/** All mutable development state stays outside the daily-use profile. */
export function developmentEnvironment(env = process.env, home = homedir()) {
  const data = env.LILKA_DEV_DATA_DIR?.trim() || path.join(home, '.lilka-dev');
  if (!path.isAbsolute(data)) throw new Error('LILKA_DEV_DATA_DIR must be an absolute path');
  const dailyUseRoots = [path.join(home, '.lilka'), path.join(home, '.config', 'lilkatech', 'lilka')].map((root) => canonical(root));
  const resolved = canonical(data);
  const overlapsDailyUse = dailyUseRoots.some(
    (root) => resolved === root || resolved.startsWith(`${root}${path.sep}`) || root.startsWith(`${resolved}${path.sep}`),
  );
  if (overlapsDailyUse) {
    throw new Error('Development data must be separate from the daily-use profile');
  }
  return {
    ...env,
    NODE_ENV: 'DEV',
    LILKA_DATA_DIR: resolved,
    LILKA_DATABASE_PATH: path.join(resolved, 'lilka.db'),
    DATABASE_PATH: path.join(resolved, 'lilka-api.db'),
    DATABASE_URL: 'sqlite:dev.db',
    LILKA_MEMORY_USER_ROOT: path.join(resolved, 'memory', 'users'),
    LILKA_MEMORY_PROJECT_ROOT: path.join(resolved, 'memory', 'projects'),
    LILKA_PLUGIN_STORAGE_PATH: path.join(resolved, 'plugins'),
    LILKA_LEGACY_TIG_ROOT: path.join(resolved, 'tig'),
    LILKA_WORKTREE_ROOT: path.join(resolved, 'worktrees'),
    LILKA_WORKSPACE_BUNDLE_ROOT: path.join(resolved, 'workspaces'),
    LILKA_RUNTIME_HEARTBEAT_FILE: path.join(resolved, 'runtime-heartbeat.json'),
    LILKA_DESKTOP_ENDPOINT_FILE: path.join(resolved, 'runtime-endpoint.json'),
  };
}
