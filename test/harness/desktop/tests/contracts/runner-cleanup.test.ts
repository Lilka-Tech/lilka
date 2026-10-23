import { describe, expect, test } from 'bun:test';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHarnessEnvironment } from '../../runner/environment.mjs';
import { closePackagedResources } from '../../runner/packaged-runner.mjs';
import { runQualitySmoke } from '../../runner/quality-smoke-cli.mjs';

describe('Harness cleanup failure paths without launching Electron', () => {
  test('a browser close that never resolves reaches supervisor cleanup within a bounded deadline', async () => {
    const calls: string[] = [];
    const report: any = { status: 'quality-passed-performance-inconclusive' };
    const started = performance.now();
    await closePackagedResources({
      browser: {
        close: () => {
          calls.push('browser');
          return new Promise(() => {});
        },
      },
      supervisor: {
        close: async () => {
          calls.push('supervisor');
          return { status: 'exit-confirmed' };
        },
      },
      report,
      browserCloseTimeoutMs: 20,
    });
    expect(calls).toEqual(['browser', 'supervisor']);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(report.browserCleanupError).toContain('deadline exceeded');
    expect(report.cleanup.status).toBe('exit-confirmed');
    expect(report.status).toBe('failed');
  });

  test('rejected browser and supervisor cleanup retain both failure evidences', async () => {
    const report: any = {};
    await closePackagedResources({
      browser: {
        close: async () => {
          throw new Error('CDP rejected');
        },
      },
      supervisor: {
        close: async () => {
          throw new Error('owned PID remains');
        },
      },
      report,
      browserCloseTimeoutMs: 20,
    });
    expect(report.browserCleanupError).toBe('CDP rejected');
    expect(report.cleanup).toEqual({ status: 'failed', reason: 'owned PID remains' });
  });

  for (const failure of ['supervisor', 'platform']) {
    test(`rejected ${failure} setup still cleans the allocated environment and preserves error records`, async () => {
      const environment = await createHarnessEnvironment();
      let environmentCleanup = 0;
      let supervisorCleanup = 0;
      let platformAttempts = 0;
      try {
        await expect(
          runQualitySmoke({
            dependencies: {
              createEnvironment: async () => ({
                ...environment,
                cleanup: async (options: any) => {
                  environmentCleanup++;
                  await environment.cleanup(options);
                },
              }),
              createSupervisor: async () => {
                if (failure === 'supervisor') throw new Error('supervisor setup rejected');
                return {
                  close: async () => {
                    supervisorCleanup++;
                    throw new Error('supervisor cleanup rejected');
                  },
                };
              },
              startPlatform: async () => {
                platformAttempts++;
                throw new Error('platform setup rejected');
              },
            },
          } as any),
        ).rejects.toThrow(failure === 'supervisor' ? 'supervisor setup rejected' : 'Harness or fixture cleanup failed');
        expect(environmentCleanup).toBe(1);
        expect(supervisorCleanup).toBe(failure === 'platform' ? 1 : 0);
        expect(platformAttempts).toBe(failure === 'platform' ? 1 : 0);
        const evidence = JSON.parse(await readFile(path.join(environment.paths.artifacts, 'fixture-records.json'), 'utf8'));
        expect(evidence.setupError.message).toBe(`${failure} setup rejected`);
        expect(evidence.cleanupErrors).toEqual(failure === 'platform' ? ['supervisor cleanup rejected'] : []);
      } finally {
        await rm(environment.root, { recursive: true, force: true });
      }
    });
  }
});
