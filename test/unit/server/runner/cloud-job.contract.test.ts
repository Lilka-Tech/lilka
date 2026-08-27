import { describe, expect, it } from 'bun:test';
import { RunnerExecutionPort, TrustedSmokeRunnerExecution } from '@/server/runner/domain/runner-execution.port';
import { type ClaimedCloudJob, RunnerJobRepository } from '@/server/runner/domain/runner-job.repository';
import { RunnerLoopService } from '@/server/runner/domain/runner-loop.service';
import { assertCloudRunTransition } from '@/server/shared/cloud/cloud-job.contract';

describe('cloud runner contracts', () => {
  it('allows the durable lifecycle and rejects terminal rewrites', () => {
    expect(() => assertCloudRunTransition('queued', 'claimed')).not.toThrow();
    expect(() => assertCloudRunTransition('claimed', 'provisioning')).not.toThrow();
    expect(() => assertCloudRunTransition('provisioning', 'running')).not.toThrow();
    expect(() => assertCloudRunTransition('running', 'succeeded')).not.toThrow();
    expect(() => assertCloudRunTransition('succeeded', 'running')).toThrow('Invalid cloud run transition');
  });

  it('keeps trusted smoke execution allowlisted and multi-tenant production fail-closed', async () => {
    const previous = { ...process.env };
    Object.assign(process.env, {
      NODE_ENV: 'TEST',
      RUNNER_TRUSTED_TENANT_IDS: 'tenant-a',
      RUNNER_TRUSTED_ARTIFACT_DIGESTS: 'sha256:a',
    });
    const execution = new TrustedSmokeRunnerExecution();
    const job = {
      schemaVersion: 1 as const,
      runId: 'run-a',
      tenantId: 'tenant-a',
      deploymentRevisionId: 'revision-a',
      artifactDigest: 'sha256:a',
      inputRef: 'inline:test',
      workloadSecretTokenRef: null,
      limits: { deadline: new Date().toISOString(), durationMs: 1, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
      priority: 0,
      correlationId: 'correlation-a',
    };
    expect((await execution.execute(job, new AbortController().signal)).status).toBe('succeeded');
    await expect(execution.execute({ ...job, tenantId: 'tenant-b' }, new AbortController().signal)).rejects.toThrow('not allowlisted');
    process.env = previous;
  });

  it('turns a runtime deadline into a durable timed_out outcome', async () => {
    const previousPoll = process.env.RUNNER_POLL_MS;
    process.env.RUNNER_POLL_MS = '5';
    const job: ClaimedCloudJob = {
      attemptId: 'attempt-a',
      job: {
        schemaVersion: 1,
        runId: 'run-timeout',
        tenantId: 'tenant-a',
        deploymentRevisionId: 'revision-a',
        artifactDigest: 'sha256:a',
        inputRef: 'inline:test',
        workloadSecretTokenRef: null,
        limits: { deadline: new Date(Date.now() + 20).toISOString(), durationMs: 20, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
        priority: 0,
        correlationId: 'correlation-a',
      },
    };
    let claimed = false;
    let terminal: string | undefined;
    class Jobs extends RunnerJobRepository {
      async claimNext() {
        if (claimed) return null;
        claimed = true;
        return job;
      }
      async heartbeat() {
        return true;
      }
      async isCancellationRequested() {
        return false;
      }
      async transition() {}
      async complete(_runId: string, _attemptId: string, _runnerId: string, status: string) {
        terminal = status;
      }
      async recoverStale() {
        return 0;
      }
    }
    class Execution extends RunnerExecutionPort {
      async execute(_job: typeof job.job, signal: AbortSignal): Promise<never> {
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
      }
    }
    const loop = new RunnerLoopService(new Jobs(), new Execution());
    loop.onApplicationBootstrap();
    for (let index = 0; index < 20 && terminal === undefined; index++) await new Promise((resolve) => setTimeout(resolve, 5));
    await loop.onApplicationShutdown();
    expect(terminal).toBe('timed_out');
    process.env.RUNNER_POLL_MS = previousPoll;
  });
});
