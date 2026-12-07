import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareHarnessProcessInspector } from './process-inspector.mjs';

/** Private child environment. Never spread caller credentials or change the caller's HOME. */
export async function createHarnessEnvironment({
  parent = process.env,
  baseDir = process.platform === 'darwin' && !process.env.LILKA_HARNESS_RUN_ID ? '/tmp' : tmpdir(),
} = {}) {
  const root = await realpath(await mkdtemp(path.join(baseDir, 'lilka-quality-')));
  const runId = randomUUID();
  const paths = Object.fromEntries(['home', 'data', 'cache', 'tmp', 'logs', 'artifacts', 'workspaces'].map((key) => [key, path.join(root, key)]));
  await Promise.all(Object.values(paths).map((directory) => mkdir(directory, { recursive: true })));
  let nodePath;
  try {
    // Resolve once before stripping PATH; nested harnesses inherit only this
    // canonical runtime path, never the parent's full environment or PATH.
    const candidate = parent.LILKA_HARNESS_NODE_PATH ?? execFileSync('/usr/bin/which', ['node'], { env: parent, encoding: 'utf8', timeout: 2000 }).trim();
    if (!path.isAbsolute(candidate)) throw new Error('HARNESS_NODE_PATH_INVALID');
    nodePath = await realpath(candidate);
    if (!(await stat(nodePath)).isFile()) throw new Error('HARNESS_NODE_PATH_INVALID');
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  const env = {
    PATH: ['/usr/bin', '/bin', '/usr/sbin', '/sbin', path.dirname(process.execPath), path.dirname(nodePath)].join(path.delimiter),
    LILKA_HARNESS_NODE_PATH: nodePath,
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    TZ: 'America/Sao_Paulo',
    HOME: paths.home,
    USERPROFILE: paths.home,
    TMPDIR: paths.tmp,
    TMP: paths.tmp,
    TEMP: paths.tmp,
    MAC_CHROMIUM_TMPDIR: paths.tmp,
    XDG_CONFIG_HOME: path.join(paths.home, '.config'),
    XDG_CACHE_HOME: paths.cache,
    LILKA_HARNESS_RUN_ID: runId,
    LILKA_DATA_DIR: paths.data,
    LILKA_DATABASE_PATH: path.join(paths.data, 'lilka.db'),
    LILKA_RUNTIME_HEARTBEAT_FILE: path.join(paths.data, 'runtime-heartbeat.json'),
    LILKA_MEMORY_USER_ROOT: path.join(paths.data, 'memory', 'users'),
    LILKA_MEMORY_PROJECT_ROOT: path.join(paths.data, 'memory', 'projects'),
  };
  try {
    await prepareHarnessProcessInspector({ paths, env });
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  // Display/socket selection is not credential material; keep only when the platform needs it.
  for (const key of ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'SYSTEMROOT', 'WINDIR']) {
    if (parent[key]) env[key] = parent[key];
  }
  let cleaned = false;
  return {
    root,
    runId,
    env,
    paths,
    async cleanup({ preserveArtifacts = false } = {}) {
      if (cleaned) return;
      if (preserveArtifacts) {
        await Promise.all(
          Object.entries(paths)
            .filter(([key]) => key !== 'artifacts')
            .map(([, dir]) => rm(dir, { recursive: true, force: true })),
        );
      } else await rm(root, { recursive: true, force: true });
      cleaned = true;
    },
  };
}
