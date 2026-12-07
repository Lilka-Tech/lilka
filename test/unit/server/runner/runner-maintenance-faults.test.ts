import { expect, it } from 'bun:test';
import { FailClosedRunnerArtifactPublisher } from '@/server/apps/coding-agents/runner/domain/runner-artifact.publisher';
import { RunnerLoopService } from '@/server/apps/coding-agents/runner/domain/runner-loop.service';

for (const fault of ['heartbeat', 'cancellation'] as const)
  it(`contains ${fault} database rejection and aborts work without an unhandled timer promise`, async () => {
    const values = {
      REDIS_URL: 'redis://fixture.invalid',
      RUNNER_POLL_MS: '5',
      RUNNER_LEASE_MS: '30',
      RUNNER_TRUSTED_TENANT_IDS: 'fixture',
      RUNNER_TRUSTED_ARTIFACT_DIGESTS: 'sha256:fixture',
      CLOUD_MULTI_TENANT_EXECUTION_ENABLED: 'false',
    };
    const original = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
    Object.assign(process.env, values);
    let claimed = false,
      terminal: string | undefined,
      reason: unknown;
    const job = {
      attemptId: 'attempt',
      job: {
        runId: 'run',
        tenantId: 'fixture',
        artifactDigest: 'sha256:fixture',
        limits: {
          durationMs: 10000,
          deadline: new Date(Date.now() + 10000).toISOString(),
        },
      },
    };
    const jobs = {
      recoverStale: async () => 0,
      claimNext: async () => {
        if (claimed) return null;
        claimed = true;
        return job;
      },
      transition: async () => {},
      heartbeat: async () => {
        if (fault === 'heartbeat') throw new Error('DB_OFFLINE');
        return true;
      },
      isCancellationRequested: async () => {
        if (fault === 'cancellation') throw new Error('DB_OFFLINE');
        return false;
      },
      complete: async (_a: unknown, _b: unknown, _c: unknown, state: string) => {
        terminal = state;
      },
    };
    const execution = {
      execute: async (_job: unknown, signal: AbortSignal) =>
        new Promise<never>((_resolve, reject) =>
          signal.addEventListener(
            'abort',
            () => {
              reason = signal.reason;
              reject(new Error('aborted'));
            },
            { once: true },
          ),
        ),
    };
    const loop = new RunnerLoopService(jobs as any, execution as any, new FailClosedRunnerArtifactPublisher());
    try {
      loop.onApplicationBootstrap();
      for (let i = 0; i < 400 && !terminal; i++) await Bun.sleep(5);
      expect(terminal).toBe('failed');
      expect(reason).toBe(fault === 'heartbeat' ? 'heartbeat_failed' : 'cancellation_check_failed');
    } finally {
      await loop.onApplicationShutdown();
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
