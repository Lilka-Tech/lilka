import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

function canonical(candidate) {
  if (existsSync(candidate)) return realpathSync(candidate);
  const parent = path.dirname(candidate);
  return parent === candidate ? candidate : path.join(canonical(parent), path.basename(candidate));
}

/**
 * Resolves the canonical local Lilka data directory (`~/.config/lilkatech/lilka` by default)
 * so `start:dev` operates directly on the real local Lilka profile with live reload.
 */
export function developmentEnvironment(env = process.env, home = homedir()) {
  const data = env.LILKA_DATA_DIR?.trim() || env.LILKA_DEV_DATA_DIR?.trim() || path.join(home, '.config', 'lilkatech', 'lilka');
  if (!path.isAbsolute(data)) throw new Error('LILKA_DATA_DIR must be an absolute path');
  const resolved = canonical(data);
  return {
    ...env,
    NODE_ENV: 'DEV',
    LILKA_DATA_DIR: resolved,
    LILKA_DATABASE_PATH: path.join(resolved, 'lilka.db'),
    DATABASE_PATH: path.join(resolved, 'lilka-api.db'),
    DATABASE_URL: 'sqlite:dev.db',
    LILKA_PLUGIN_STORAGE_PATH: path.join(resolved, 'plugins'),
    LILKA_LEGACY_TIG_ROOT: path.join(resolved, 'tig'),
    LILKA_WORKTREE_ROOT: path.join(resolved, 'worktrees'),
    LILKA_WORKSPACE_BUNDLE_ROOT: path.join(resolved, 'workspaces'),
    LILKA_RUNTIME_HEARTBEAT_FILE: path.join(resolved, 'runtime-heartbeat.json'),
    LILKA_DESKTOP_ENDPOINT_FILE: path.join(resolved, 'runtime-endpoint.json'),
  };
}
