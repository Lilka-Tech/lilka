import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';
import { RunnerArtifactPublisher } from './runner-artifact.publisher';
import { RunnerExecutionPort } from './runner-execution.port';
import { RunnerJobRepository } from './runner-job.repository';
import { runnerTrustScope } from './runner-trust-policy';

@Injectable()
export class RunnerLoopService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RunnerLoopService.name);
  private readonly runnerId = process.env.RUNNER_ID ?? randomUUID();
  private readonly leaseMs = Number(process.env.RUNNER_LEASE_MS ?? 30_000);
  private readonly pollMs = Number(process.env.RUNNER_POLL_MS ?? 1_000);
  private readonly controller = new AbortController();
  private loopPromise?: Promise<void>;
  private processing = false;
  private wakeResolve?: () => void;

  constructor(
    private readonly jobs: RunnerJobRepository,
    private readonly execution: RunnerExecutionPort,
    private readonly artifacts: RunnerArtifactPublisher,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.isExecutionEnabled()) {
      this.logger.warn('Runner requires REDIS_URL and explicit trusted tenant/artifact allowlists; execution loop is idle');
      return;
    }
    this.loopPromise = this.runLoop();
  }

  async onApplicationShutdown(): Promise<void> {
    this.controller.abort();
    await this.loopPromise;
  }

  isActive(): boolean {
    return this.isExecutionEnabled();
  }

  isReady(): boolean {
    return this.isExecutionEnabled() && !this.controller.signal.aborted;
  }

  wake(): void {
    this.wakeResolve?.();
  }

  isProcessing(): boolean {
    return this.processing;
  }

  private async runLoop(): Promise<void> {
    while (!this.controller.signal.aborted) {
      try {
        await this.jobs.recoverStale();
        const claimed = await this.jobs.claimNext(this.runnerId, this.leaseMs);
        if (!claimed) {
          await this.wait();
          continue;
        }
        this.processing = true;
        await this.jobs.transition(claimed.job.runId, claimed.attemptId, this.runnerId, 'provisioning');
        await this.jobs.transition(claimed.job.runId, claimed.attemptId, this.runnerId, 'running');
        const executionController = new AbortController();
        let checkingHeartbeat = false;
        const heartbeat = setInterval(
          async () => {
            if (checkingHeartbeat || executionController.signal.aborted) return;
            checkingHeartbeat = true;
            try {
              if (!(await this.jobs.heartbeat(claimed.attemptId, this.runnerId, this.leaseMs))) executionController.abort('lease_lost');
            } catch {
              this.logger.warn('Runner heartbeat failed; aborting execution');
              executionController.abort('heartbeat_failed');
            } finally {
              checkingHeartbeat = false;
            }
          },
          Math.max(1_000, this.leaseMs / 3),
        );
        const abortOnShutdown = () => executionController.abort('shutdown');
        this.controller.signal.addEventListener('abort', abortOnShutdown, {
          once: true,
        });
        const remainingMs = Math.min(claimed.job.limits.durationMs, new Date(claimed.job.limits.deadline).getTime() - Date.now());
        const deadline = setTimeout(() => executionController.abort('deadline'), Math.max(0, remainingMs));
        let checkingCancellation = false;
        const cancellation = setInterval(
          async () => {
            if (checkingCancellation || executionController.signal.aborted) return;
            checkingCancellation = true;
            try {
              if (await this.jobs.isCancellationRequested(claimed.job.runId)) executionController.abort('cancel_requested');
            } catch {
              this.logger.warn('Runner cancellation check failed; aborting execution');
              executionController.abort('cancellation_check_failed');
            } finally {
              checkingCancellation = false;
            }
          },
          Math.min(1_000, Math.max(250, this.pollMs)),
        );
        try {
          const result = await this.executeWithAbort(claimed.job, claimed.attemptId, executionController);
          const artifacts = await this.artifacts.publish(claimed.job, result.artifacts ?? []);
          if (artifacts.length) result.outcome.artifacts = artifacts;
          await this.jobs.complete(
            claimed.job.runId,
            claimed.attemptId,
            this.runnerId,
            result.status,
            redactCloudValue(result.outcome) as Record<string, unknown>,
            result.usage,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const reason = executionController.signal.reason;
          const status = reason === 'cancel_requested' ? 'cancelled' : reason === 'deadline' ? 'timed_out' : 'failed';
          const code = status === 'cancelled' ? 'RUN_CANCELLED' : status === 'timed_out' ? 'RUN_TIMEOUT' : 'RUNNER_EXECUTION_FAILED';
          await this.jobs.complete(
            claimed.job.runId,
            claimed.attemptId,
            this.runnerId,
            status,
            redactCloudValue({ code, message }) as Record<string, unknown>,
            {},
          );
        } finally {
          clearInterval(heartbeat);
          clearInterval(cancellation);
          clearTimeout(deadline);
          this.controller.signal.removeEventListener('abort', abortOnShutdown);
          this.processing = false;
        }
      } catch (error) {
        this.logger.error(error instanceof Error ? error.stack : String(error));
        await this.wait();
      }
    }
  }

  private isExecutionEnabled(): boolean {
    const trust = runnerTrustScope();
    return (
      Boolean(process.env.REDIS_URL?.trim()) &&
      trust.tenantIds.length > 0 &&
      trust.artifactDigests.length > 0 &&
      process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED !== 'true'
    );
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timeout);
        this.controller.signal.removeEventListener('abort', finish);
        this.wakeResolve = undefined;
        resolve();
      };
      const timeout = setTimeout(finish, this.pollMs);
      this.wakeResolve = finish;
      this.controller.signal.addEventListener('abort', finish, { once: true });
    });
  }

  private async executeWithAbort(job: Parameters<RunnerExecutionPort['execute']>[0], attemptId: string, controller: AbortController) {
    if (controller.signal.aborted) throw new Error(String(controller.signal.reason ?? 'Execution aborted'));
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error(String(controller.signal.reason ?? 'Execution aborted')));
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([
        this.execution.execute(job, controller.signal, (call, usage) => this.jobs.recordModelUsage(job.runId, attemptId, this.runnerId, call, usage)),
        aborted,
      ]);
    } finally {
      if (onAbort) controller.signal.removeEventListener('abort', onAbort);
    }
  }
}
