import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Private writable state for one child runtime; never change the caller's environment. */
export function createTestRuntimeEnvironment(parent = process.env) {
  const directory = mkdtempSync(join(tmpdir(), 'lilka-test-runtime-'));
  return {
    directory,
    cacheDir: join(directory, 'vite-cache'),
    env: {
      ...parent,
      LILKA_DATA_DIR: directory,
      LILKA_RUNTIME_HEARTBEAT_FILE: join(directory, 'runtime-heartbeat.json'),
      LILKA_MEMORY_USER_ROOT: join(directory, 'memory', 'users'),
      LILKA_MEMORY_PROJECT_ROOT: join(directory, 'memory', 'projects'),
    },
    cleanup() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
