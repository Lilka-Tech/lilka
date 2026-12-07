import type { CloudExecutionBackend } from './cloud-execution.contract';
import { id, type RunAttempt } from './cloud-models';
import { CloudRunService } from './cloud-run.service';
import { InMemoryCloudStore } from './cloud-store';

export class CloudWorkerService {
  constructor(
    private store: InMemoryCloudStore,
    private runs: CloudRunService,
    private backend: CloudExecutionBackend,
    private leaseMs = 30_000,
    private maxAttempts = 3,
  ) {}

  claim(runId: string, workerId: string, now = new Date()): RunAttempt {
    return this.store.atomic(`lease:${runId}`, () => {
      const run = this.store.runs.get(runId);
      if (!run || run.status !== 'queued') throw new Error('run is not claimable');
      const live = [...this.store.attempts.values()].find(
        (item) => item.runId === runId && ['leased', 'running'].includes(item.status) && new Date(item.leaseExpiresAt) > now,
      );
      if (live) throw new Error('run already has a live lease');
      const number = [...this.store.attempts.values()].filter((item) => item.runId === runId).length + 1;
      if (number > this.maxAttempts) throw new Error('maximum attempts exceeded');
      const attempt: RunAttempt = {
        id: id(),
        runId,
        number,
        status: 'leased',
        leaseOwner: workerId,
        leaseExpiresAt: new Date(now.getTime() + this.leaseMs).toISOString(),
      };
      this.store.attempts.set(attempt.id, attempt);
      this.runs.transition(runId, 'running');
      return attempt;
    });
  }

  heartbeat(attemptId: string, workerId: string, now = new Date()): RunAttempt {
    const attempt = this.requireOwned(attemptId, workerId);
    if (!['leased', 'running'].includes(attempt.status)) throw new Error('attempt is terminal');
    attempt.leaseExpiresAt = new Date(now.getTime() + this.leaseMs).toISOString();
    return attempt;
  }

  async execute(attemptId: string, workerId: string, input: unknown, secretBindings: Record<string, string>) {
    const attempt = this.requireOwned(attemptId, workerId);
    const run = this.store.runs.get(attempt.runId);
    if (!run) throw new Error('run not found');
    const artifact = this.store.artifacts.get(run.artifactDigest);
    if (!artifact || artifact.suspendedAt) throw new Error('artifact unavailable');
    attempt.status = 'running';
    attempt.startedAt = new Date().toISOString();
    const { sandboxId } = await this.backend.create({
      tenantId: run.tenantId,
      runId: run.id,
      attemptId,
      artifactDigest: run.artifactDigest,
      manifest: artifact.manifest,
      input,
      secretBindings,
    });
    attempt.sandboxId = sandboxId;
    try {
      const result = await this.backend.exec(sandboxId);
      const current = this.store.runs.get(run.id);
      if (!current) throw new Error('run not found');
      if (current.status === 'cancel_requested') {
        attempt.status = 'cancelled';
        this.runs.transition(run.id, 'cancelled');
      } else if (result.exitCode === 0) {
        attempt.status = 'succeeded';
        attempt.usage = result.usage;
        this.runs.transition(run.id, 'succeeded', { output: result.output });
      } else {
        attempt.status = 'failed';
        attempt.errorCode = 'SANDBOX_EXIT';
        this.runs.transition(run.id, 'failed', { exitCode: result.exitCode });
      }
      attempt.terminalAt = new Date().toISOString();
      return result;
    } finally {
      await this.backend.destroy(sandboxId);
    }
  }

  async cancel(runId: string): Promise<void> {
    const run = this.store.runs.get(runId);
    if (!run) throw new Error('run not found');
    if (run.status === 'queued' || run.status === 'running') this.runs.transition(runId, 'cancel_requested');
    const attempt = [...this.store.attempts.values()].find((item) => item.runId === runId && item.sandboxId && ['leased', 'running'].includes(item.status));
    if (attempt?.sandboxId) await this.backend.cancel(attempt.sandboxId);
  }

  recoverStale(now = new Date()): string[] {
    const recovered: string[] = [];
    for (const attempt of this.store.attempts.values()) {
      if (!['leased', 'running'].includes(attempt.status) || new Date(attempt.leaseExpiresAt) > now) continue;
      attempt.status = 'stale';
      attempt.terminalAt = now.toISOString();
      attempt.errorCode = 'LEASE_EXPIRED';
      const run = this.store.runs.get(attempt.runId);
      if (run?.status === 'running') {
        run.status = 'queued';
        recovered.push(run.id);
      }
    }
    return recovered;
  }

  private requireOwned(attemptId: string, workerId: string) {
    const item = this.store.attempts.get(attemptId);
    if (!item || item.leaseOwner !== workerId) throw new Error('attempt lease is not owned by worker');
    return item;
  }
}
