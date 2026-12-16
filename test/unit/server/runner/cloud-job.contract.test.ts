import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Queue, Worker } from 'bullmq';
import { FailClosedRunnerArtifactPublisher } from '@/server/apps/coding-agents/runner/domain/runner-artifact.publisher';
import { RunnerExecutionPort } from '@/server/apps/coding-agents/runner/domain/runner-execution.port';
import { type ClaimedCloudJob, RunnerJobRepository } from '@/server/apps/coding-agents/runner/domain/runner-job.repository';
import { RunnerLoopService } from '@/server/apps/coding-agents/runner/domain/runner-loop.service';
import { assertCloudRunTransition, type CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';

const originalTrust = {
  tenants: process.env.RUNNER_TRUSTED_TENANT_IDS,
  artifacts: process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS,
  multi: process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED,
};
beforeEach(() => {
  process.env.RUNNER_TRUSTED_TENANT_IDS = 'tenant-a';
  process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = 'sha256:a';
  process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';
});
afterEach(() => {
  for (const [key, value] of Object.entries({
    RUNNER_TRUSTED_TENANT_IDS: originalTrust.tenants,
    RUNNER_TRUSTED_ARTIFACT_DIGESTS: originalTrust.artifacts,
    CLOUD_MULTI_TENANT_EXECUTION_ENABLED: originalTrust.multi,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});
describe('cloud runner contracts', () => {
  it('allows the durable lifecycle and rejects terminal rewrites', () => {
    expect(() => assertCloudRunTransition('queued', 'claimed')).not.toThrow();
    expect(() => assertCloudRunTransition('claimed', 'provisioning')).not.toThrow();
    expect(() => assertCloudRunTransition('provisioning', 'running')).not.toThrow();
    expect(() => assertCloudRunTransition('running', 'succeeded')).not.toThrow();
    expect(() => assertCloudRunTransition('succeeded', 'running')).toThrow('Invalid cloud run transition');
  });

  it('routes harness execution through the runner execution port contract', async () => {
    class Execution extends RunnerExecutionPort {
      async execute(job: CloudJobEnvelope) {
        return {
          status: 'succeeded' as const,
          outcome: { output: `completed:${job.runId}` },
          usage: { durationMs: 12 },
        };
      }
    }
    const execution = new Execution();
    const job = {
      schemaVersion: 1 as const,
      runId: 'run-a',
      tenantId: 'tenant-a',
      deploymentRevisionId: 'revision-a',
      artifactDigest: 'sha256:a',
      inputRef: 'inline:test',
      workloadSecretTokenRef: null,
      limits: {
        deadline: new Date().toISOString(),
        durationMs: 1,
        memoryMiB: 1,
        cpuMillis: 1,
        allowedHosts: [],
      },
      priority: 0,
      correlationId: 'correlation-a',
    };
    await expect(execution.execute(job, new AbortController().signal)).resolves.toMatchObject({
      status: 'succeeded',
      outcome: { output: 'completed:run-a' },
    });
  });

  it('turns a runtime deadline into a durable timed_out outcome', async () => {
    const previous = {
      poll: process.env.RUNNER_POLL_MS,
      redis: process.env.REDIS_URL,
    };
    process.env.RUNNER_POLL_MS = '5';
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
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
        limits: {
          deadline: new Date(Date.now() + 20).toISOString(),
          durationMs: 20,
          memoryMiB: 1,
          cpuMillis: 1,
          allowedHosts: [],
        },
        priority: 0,
        correlationId: 'correlation-a',
      },
    };
    let claimed = false;
    let terminal: string | undefined;
    class Jobs extends RunnerJobRepository {
      async recordModelUsage() {}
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
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          }),
        );
      }
    }
    const loop = new RunnerLoopService(new Jobs(), new Execution(), new FailClosedRunnerArtifactPublisher());
    loop.onApplicationBootstrap();
    for (let index = 0; index < 20 && terminal === undefined; index++) await new Promise((resolve) => setTimeout(resolve, 5));
    await loop.onApplicationShutdown();
    expect(terminal).toBe('timed_out');
    process.env.RUNNER_POLL_MS = previous.poll;
    process.env.REDIS_URL = previous.redis;
  });

  it('polls persisted cancellation and records cancelled instead of failed', async () => {
    const previous = {
      poll: process.env.RUNNER_POLL_MS,
      redis: process.env.REDIS_URL,
    };
    process.env.RUNNER_POLL_MS = '1';
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    let claimed = false;
    let terminal: string | undefined;
    class Jobs extends RunnerJobRepository {
      async recordModelUsage() {}
      async claimNext() {
        if (claimed) return null;
        claimed = true;
        return {
          attemptId: 'attempt-cancel',
          job: {
            schemaVersion: 1 as const,
            runId: 'run-cancel',
            tenantId: 'tenant-a',
            deploymentRevisionId: 'revision-a',
            artifactDigest: 'sha256:a',
            inputRef: 'inline:test',
            workloadSecretTokenRef: null,
            limits: {
              deadline: new Date(Date.now() + 2_000).toISOString(),
              durationMs: 2_000,
              memoryMiB: 1,
              cpuMillis: 1,
              allowedHosts: [],
            },
            priority: 0,
            correlationId: 'correlation-a',
          },
        };
      }
      async heartbeat() {
        return true;
      }
      async isCancellationRequested() {
        return true;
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
      async execute(_job: CloudJobEnvelope, signal: AbortSignal): Promise<never> {
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
      }
    }
    const loop = new RunnerLoopService(new Jobs(), new Execution(), new FailClosedRunnerArtifactPublisher());
    loop.onApplicationBootstrap();
    for (let index = 0; index < 80 && terminal === undefined; index++) await new Promise((resolve) => setTimeout(resolve, 5));
    await loop.onApplicationShutdown();
    expect(terminal).toBe('cancelled');
    process.env.RUNNER_POLL_MS = previous.poll;
    process.env.REDIS_URL = previous.redis;
  });

  it('installed BullMQ rejects the historical colon queue before network access', () => {
    expect(() => new Queue('lilka:cloud-runs')).toThrow('Queue name cannot contain :');
    expect(
      () =>
        new Worker('lilka:cloud-runs', async () => {}, {
          connection: { host: '127.0.0.1' },
          autorun: false,
        }),
    ).toThrow('Queue name cannot contain :');
  });
});
