import { createHash } from 'node:crypto';
import { CloudDeploymentService } from './cloud-deployment.service';
import { type CloudRun, type CloudRunStatus, id } from './cloud-models';
import { InMemoryCloudStore } from './cloud-store';

export interface CloudRunGate {
  assertCanExecute(tenantId: string): Promise<void>;
  reserve(tenantId: string, runId: string): Promise<void>;
  release(tenantId: string, runId: string): Promise<void>;
}

function allowedTransitions(status: CloudRunStatus): CloudRunStatus[] {
  if (status === 'queued') return ['running', 'cancel_requested', 'failed'];
  if (status === 'running') return ['cancel_requested', 'succeeded', 'failed', 'timed_out'];
  if (status === 'cancel_requested') return ['cancelled', 'failed'];
  return [];
}

export class CloudRunService {
  constructor(
    private store: InMemoryCloudStore,
    private deployments: CloudDeploymentService,
    private gate: CloudRunGate,
  ) {}

  async create(input: {
    tenantId: string;
    deploymentId: string;
    idempotencyKey: string;
    trigger: CloudRun['trigger'];
    payload: unknown;
    priority?: number;
  }): Promise<CloudRun> {
    const existing = [...this.store.runs.values()].find((run) => run.tenantId === input.tenantId && run.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
    await this.gate.assertCanExecute(input.tenantId);
    const { deployment, revision } = this.deployments.requireActive(input.deploymentId, input.tenantId);
    const runId = id();
    await this.gate.reserve(input.tenantId, runId);
    try {
      return this.store.atomic(`create:${input.tenantId}:${input.idempotencyKey}`, () => {
        const again = [...this.store.runs.values()].find((run) => run.tenantId === input.tenantId && run.idempotencyKey === input.idempotencyKey);
        if (again) return again;
        const payloadJson = JSON.stringify(input.payload);
        const run: CloudRun = {
          id: runId,
          tenantId: input.tenantId,
          deploymentId: deployment.id,
          deploymentRevisionId: revision.id,
          artifactDigest: revision.artifactDigest,
          idempotencyKey: input.idempotencyKey,
          trigger: input.trigger,
          inputRef: `inline:sha256:${createHash('sha256').update(payloadJson).digest('hex')}`,
          status: 'queued',
          createdAt: new Date().toISOString(),
        };
        this.store.runs.set(run.id, run);
        const message = {
          id: id(),
          schemaVersion: 1 as const,
          tenantId: run.tenantId,
          runId: run.id,
          priority: input.priority ?? 0,
          availableAt: new Date().toISOString(),
          attempts: 0,
        };
        this.store.outbox.set(message.id, message);
        return run;
      });
    } catch (error) {
      await this.gate.release(input.tenantId, runId);
      throw error;
    }
  }

  transition(runId: string, next: CloudRunStatus, outcome?: Record<string, unknown>): CloudRun {
    const run = this.store.runs.get(runId);
    if (!run) throw new Error('run not found');
    if (!allowedTransitions(run.status).includes(next)) throw new Error(`invalid run transition: ${run.status} -> ${next}`);
    run.status = next;
    if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(next)) {
      run.terminalAt = new Date().toISOString();
      run.outcome = outcome;
    }
    if (next === 'cancel_requested') run.cancelRequestedAt = new Date().toISOString();
    return run;
  }
}

export class FairCloudDispatcher {
  private lastTenant?: string;
  constructor(private store: InMemoryCloudStore) {}
  publishPending(now = new Date()): number {
    let count = 0;
    for (const message of this.store.outbox.values())
      if (!message.publishedAt && !message.deadLetteredAt && new Date(message.availableAt) <= now) {
        message.publishedAt = now.toISOString();
        count++;
      }
    return count;
  }
  next(): { runId: string; tenantId: string } | undefined {
    const candidates = [...this.store.outbox.values()].filter(
      (item) => item.publishedAt && !item.deadLetteredAt && this.store.runs.get(item.runId)?.status === 'queued',
    );
    candidates.sort((a, b) => b.priority - a.priority || a.availableAt.localeCompare(b.availableAt));
    const selected = candidates.find((item) => item.tenantId !== this.lastTenant) ?? candidates[0];
    if (!selected) return undefined;
    this.lastTenant = selected.tenantId;
    return { runId: selected.runId, tenantId: selected.tenantId };
  }
}
