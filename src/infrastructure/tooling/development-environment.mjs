import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

function canonical(candidate) {
  if (existsSync(candidate)) return realpathSync(candidate);
  const parent = path.dirname(candidate);
  return parent === candidate ? candidate : path.join(canonical(parent), path.basename(candidate));
}

/**
 * A second, fully isolated instance used to compare a stable snapshot against
 * the live `start:dev` stack. It has its own data directory and ports and it is
 * started without any file watcher, so source edits never restart it.
 */
export const testInstanceDefaults = {
  dataDirectoryName: '.lilka-test',
  serverPort: 3100,
  apiPort: 3101,
  codingAgentsPort: 3103,
  vitePort: 5180,
};

function resolvePort(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function testDevelopmentEnvironment(env = process.env, home = homedir()) {
  const serverPort = resolvePort(env.LILKA_TEST_SERVER_PORT, testInstanceDefaults.serverPort);
  const apiPort = resolvePort(env.LILKA_TEST_API_PORT, testInstanceDefaults.apiPort);
  const codingAgentsPort = resolvePort(env.LILKA_TEST_CODING_AGENTS_PORT, testInstanceDefaults.codingAgentsPort);
  const vitePort = resolvePort(env.LILKA_TEST_VITE_PORT, testInstanceDefaults.vitePort);
  return developmentEnvironment(
    {
      ...env,
      LILKA_DEV_DATA_DIR: env.LILKA_TEST_DATA_DIR?.trim() || path.join(home, testInstanceDefaults.dataDirectoryName),
      PORT: String(serverPort),
      LILKA_DEV_SERVER_PORT: String(serverPort),
      LILKA_DEV_API_PORT: String(apiPort),
      LILKA_SERVER_PORT: String(serverPort),
      LILKA_VITE_PORT: String(vitePort),
      CODING_AGENTS_PORT: String(codingAgentsPort),
      CODING_AGENTS_PUBLIC_URL: `http://127.0.0.1:${codingAgentsPort}`,
      LILKA_PLATFORM_API_URL: `http://127.0.0.1:${apiPort}`,
      LILKA_CODING_AGENTS_API_URL: `http://127.0.0.1:${codingAgentsPort}`,
      LILKA_SUPERVISOR_HEALTH_URL: `http://127.0.0.1:${serverPort}/health`,
    },
    home,
  );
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
