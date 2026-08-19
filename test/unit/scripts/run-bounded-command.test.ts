import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const runner = resolve(import.meta.dir, '../../scripts/run-bounded-command.mjs');

describe('run-bounded-command', () => {
  it('propagates a successful command exit', () => {
    const result = spawnSync('node', [runner, 'node', '-e', 'process.exit(0)'], {
      encoding: 'utf8',
      timeout: 5_000,
    });

    expect(result.status).toBe(0);
  });

  it('terminates a stuck process group at the external timeout', () => {
    const result = spawnSync('node', [runner, 'node', '-e', 'setInterval(() => {}, 1000)'], {
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...process.env,
        LILKA_TEST_TIMEOUT_MS: '200',
        LILKA_TEST_WATCHDOG_POLL_MS: '50',
      },
    });

    expect(result.status).toBe(124);
    expect(result.stderr).toContain('timeout after 200 ms');
  });

  it('terminates a process group that exceeds its RSS budget', () => {
    const result = spawnSync('node', [runner, 'node', '-e', 'const blocks=[]; setInterval(() => blocks.push(Buffer.alloc(16*1024*1024, 1)), 20)'], {
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...process.env,
        LILKA_TEST_TIMEOUT_MS: '4000',
        LILKA_TEST_MAX_RSS_MIB: '20',
        LILKA_TEST_WATCHDOG_POLL_MS: '50',
      },
    });

    expect(result.status).toBe(137);
    expect(result.stderr).toContain('RSS limit exceeded');
  });

  it('terminates a process group that exceeds its process budget', () => {
    const result = spawnSync(
      'node',
      [runner, 'node', '-e', "require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)']);setInterval(()=>{},1000)"],
      {
        encoding: 'utf8',
        timeout: 5_000,
        env: {
          ...process.env,
          LILKA_TEST_TIMEOUT_MS: '4000',
          LILKA_TEST_MAX_PROCESSES: '1',
          LILKA_TEST_WATCHDOG_POLL_MS: '50',
        },
      },
    );

    expect(result.status).toBe(138);
    expect(result.stderr).toContain('process limit exceeded');
  });
});
