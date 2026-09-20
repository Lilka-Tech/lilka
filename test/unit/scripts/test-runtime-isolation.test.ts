import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createTestRuntimeEnvironment } from '../../scripts/lib/test-runtime-environment.mjs';

const runner = resolve(import.meta.dir, '../../scripts/run-bounded-command.mjs');

describe('isolated test runtime', () => {
  it('allocates distinct writable data and Vite caches without changing caller configuration', () => {
    const parent = {
      LILKA_DATA_DIR: '/synthetic/caller',
      LILKA_MEMORY_RUNTIME_ROOT: '/synthetic/installed-programs',
    };
    const first = createTestRuntimeEnvironment(parent);
    const second = createTestRuntimeEnvironment(parent);
    try {
      expect(first.directory).not.toBe(second.directory);
      expect(first.cacheDir).not.toBe(second.cacheDir);
      expect(first.env.LILKA_DATA_DIR).toBe(first.directory);
      expect(first.env.LILKA_RUNTIME_HEARTBEAT_FILE).toBe(join(first.directory, 'runtime-heartbeat.json'));
      expect(first.env.LILKA_MEMORY_USER_ROOT).toBe(join(first.directory, 'memory', 'users'));
      expect(first.env.LILKA_MEMORY_PROJECT_ROOT).toBe(join(first.directory, 'memory', 'projects'));
      expect(first.env.LILKA_MEMORY_RUNTIME_ROOT).toBe('/synthetic/installed-programs');
      expect(parent).toEqual({
        LILKA_DATA_DIR: '/synthetic/caller',
        LILKA_MEMORY_RUNTIME_ROOT: '/synthetic/installed-programs',
      });
    } finally {
      first.cleanup();
      second.cleanup();
    }
    expect(existsSync(first.directory)).toBe(false);
    expect(existsSync(second.directory)).toBe(false);
  });

  it('isolates nested Bun workers, cleans private directories and preserves the operational sentinel', () => {
    const directory = mkdtempSync(join(tmpdir(), 'lilka-wrapper-sentinel-'));
    const sentinel = join(directory, 'sentinel');
    const observed = join(directory, 'observed.json');
    const parentData = process.env.LILKA_DATA_DIR;
    writeFileSync(sentinel, 'caller-state');
    writeFileSync(
      join(directory, 'isolation.test.ts'),
      `import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
test('private child state', () => {
  expect(process.env.LILKA_DATA_DIR).not.toBe(${JSON.stringify(directory)});
  writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ data: process.env.LILKA_DATA_DIR, heartbeat: process.env.LILKA_RUNTIME_HEARTBEAT_FILE }));
  writeFileSync(process.env.LILKA_RUNTIME_HEARTBEAT_FILE!, 'private-child-heartbeat');
});`,
    );
    try {
      const result = spawnSync('node', [runner, 'node', runner, process.execPath, 'test', './isolation.test.ts'], {
        cwd: directory,
        env: {
          ...process.env,
          LILKA_DATA_DIR: directory,
          LILKA_RUNTIME_HEARTBEAT_FILE: sentinel,
        },
        encoding: 'utf8',
        timeout: 10_000,
      });
      expect(result.status).toBe(0);
      expect(result.stderr).toContain('1 pass');
      expect(readFileSync(sentinel, 'utf8')).toBe('caller-state');
      expect(process.env.LILKA_DATA_DIR).toBe(parentData);
      const child = JSON.parse(readFileSync(observed, 'utf8'));
      expect(child.data).not.toBe(directory);
      expect(existsSync(child.data)).toBe(false);
      expect(existsSync(child.heartbeat)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('preserves explicit data configuration for generic bounded commands', () => {
    const result = spawnSync('node', [runner, 'node', '-e', 'console.log(process.env.LILKA_DATA_DIR)'], {
      env: {
        ...process.env,
        LILKA_DATA_DIR: '/synthetic/explicit-smoke-data',
      },
      encoding: 'utf8',
      timeout: 5_000,
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('/synthetic/explicit-smoke-data');
  });
});
