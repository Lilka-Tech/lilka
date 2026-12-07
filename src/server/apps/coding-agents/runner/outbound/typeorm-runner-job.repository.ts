import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CloudRunBillingService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-run-billing.service';
import { CloudTaskProjectionService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task-projection.service';
import {
  assertCloudRunTransition,
  CLOUD_JOB_SCHEMA_VERSION,
  type CloudJobEnvelope,
  type CloudRunState,
  type CloudTerminalState,
} from '@/server/shared/cloud/cloud-job.contract';
import { type ClaimedCloudJob, RunnerJobRepository } from '../domain/runner-job.repository';
import { runnerTrustScope } from '../domain/runner-trust-policy';

type ClaimRow = {
  outboxId: string;
  runId: string;
  tenantId: string;
  deploymentRevisionId: string;
  artifactDigest: string;
  inputRef: string;
  trigger: Record<string, unknown>;
  priority: number;
  policy: Record<string, unknown>;
  attemptNumber: number;
};

@Injectable()
export class TypeOrmRunnerJobRepository extends RunnerJobRepository {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cloudTasks: CloudTaskProjectionService,
    private readonly billing: CloudRunBillingService,
  ) {
    super();
  }

  async claimNext(runnerId: string, leaseMs: number): Promise<ClaimedCloudJob | null> {
    const scope = runnerTrustScope();
    if (process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true' || !scope.tenantIds.length || !scope.artifactDigests.length) return null;
    return this.dataSource.transaction(async (manager) => {
      const incompatibleResult = await manager.query(
        `WITH rejected AS (
           UPDATE cloud_run_outbox SET "deadLetteredAt" = now()
            WHERE "deadLetteredAt" IS NULL AND "schemaVersion" <> $1
              AND "runId" IN (SELECT id FROM cloud_run WHERE "tenantId"::text = ANY($2::text[]) AND "artifactDigest" = ANY($3::text[]))
            RETURNING "runId", "schemaVersion"
         )
         UPDATE cloud_run r SET status = 'failed', outcome = jsonb_build_object('code','JOB_SCHEMA_INCOMPATIBLE','schemaVersion',rejected."schemaVersion"), "terminalAt" = now()
          FROM rejected WHERE r.id = rejected."runId" AND r.status = 'queued'
         RETURNING r.id AS "runId", rejected."schemaVersion"`,
        [CLOUD_JOB_SCHEMA_VERSION, scope.tenantIds, scope.artifactDigests],
      );
      const incompatible = unwrapRows<{ runId: string; schemaVersion: number }>(incompatibleResult);
      for (const rejected of incompatible)
        await this.appendEvent(manager, rejected.runId, 'failed', {
          code: 'JOB_SCHEMA_INCOMPATIBLE',
          schemaVersion: rejected.schemaVersion,
        });
      const rows = (await manager.query(
        `WITH ranked AS MATERIALIZED (
           SELECT o2.id,
                  row_number() OVER (PARTITION BY o2."tenantId" ORDER BY o2.priority DESC, o2."availableAt" ASC) AS tenant_rank,
                  COALESCE((SELECT MAX(a."startedAt") FROM cloud_run_attempt a JOIN cloud_run rr ON rr.id = a."runId" WHERE rr."tenantId" = o2."tenantId"), to_timestamp(0)) AS last_claimed
             FROM cloud_run_outbox o2 JOIN cloud_run r2 ON r2.id = o2."runId"
            WHERE r2."tenantId"::text = ANY($2::text[]) AND r2."artifactDigest" = ANY($3::text[])
              AND r2.status = 'queued' AND o2."deadLetteredAt" IS NULL AND o2."availableAt" <= now() AND o2."schemaVersion" = $1
         )
         SELECT o.id AS "outboxId", r.id AS "runId", r."tenantId", r."deploymentRevisionId", r."artifactDigest",
                r."inputRef", r.trigger, o.priority, rev.policy,
                COALESCE((SELECT MAX(a.number) FROM cloud_run_attempt a WHERE a."runId" = r.id), 0) + 1 AS "attemptNumber"
           FROM cloud_run_outbox o
           JOIN cloud_run r ON r.id = o."runId"
           JOIN cloud_deployment_revision rev ON rev.id = r."deploymentRevisionId"
           JOIN ranked candidate ON candidate.id = o.id AND candidate.tenant_rank = 1
          WHERE r.status = 'queued' AND o."deadLetteredAt" IS NULL AND o."availableAt" <= now()
            AND NOT EXISTS (
              SELECT 1 FROM cloud_kill_switch k
               WHERE k."liftedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > now())
                 AND ((k."scopeType" = 'global' AND k."scopeId" = 'cloud-execution')
                   OR (k."scopeType" = 'tenant' AND k."scopeId" = r."tenantId"::text)
                   OR (k."scopeType" = 'deployment' AND k."scopeId" = r."deploymentId"::text)
                   OR (k."scopeType" = 'artifact' AND k."scopeId" = r."artifactDigest"))
            )
            AND NOT EXISTS (
              SELECT 1 FROM cloud_kill_switch k
               WHERE k."liftedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > now())
                 AND ((k."scopeType" = 'tenant' AND k."scopeId" = r."tenantId"::text)
                   OR (k."scopeType" = 'deployment' AND k."scopeId" = r."deploymentId"::text)
                   OR (k."scopeType" = 'artifact' AND k."scopeId" = r."artifactDigest"))
            )
          ORDER BY candidate.last_claimed ASC, o.priority DESC, o."availableAt" ASC
          FOR UPDATE OF o SKIP LOCKED
          LIMIT 1`,
        [CLOUD_JOB_SCHEMA_VERSION, scope.tenantIds, scope.artifactDigests],
      )) as ClaimRow[];
      const row = rows[0];
      if (!row) return null;
      const attemptId = randomUUID();
      const leaseExpiresAt = new Date(Date.now() + leaseMs);
      const updated = await manager.query(`UPDATE cloud_run SET status = 'claimed' WHERE id = $1 AND status = 'queued' RETURNING id`, [row.runId]);
      if (!unwrapRows<{ id: string }>(updated).length) return null;
      await manager.query(
        `INSERT INTO cloud_run_attempt
          (id, "runId", number, status, "leaseOwner", "leaseExpiresAt", "startedAt")
         VALUES ($1, $2, $3, 'leased', $4, $5, now())`,
        [attemptId, row.runId, Number(row.attemptNumber), runnerId, leaseExpiresAt],
      );
      await manager.query(`UPDATE cloud_run_outbox SET "publishedAt" = COALESCE("publishedAt", now()), attempts = attempts + 1 WHERE id = $1`, [row.outboxId]);
      await this.appendEvent(manager, row.runId, 'claimed', {
        runnerId,
        attemptId,
      });
      return { attemptId, job: this.toEnvelope(row) };
    });
  }

  async heartbeat(attemptId: string, runnerId: string, leaseMs: number): Promise<boolean> {
    const result = await this.dataSource.query(
      `UPDATE cloud_run_attempt SET "leaseExpiresAt" = $1
        WHERE id = $2 AND "leaseOwner" = $3 AND status IN ('leased', 'running') AND "leaseExpiresAt" > now() RETURNING id`,
      [new Date(Date.now() + leaseMs), attemptId, runnerId],
    );
    return Array.isArray(result) && Boolean(result[0]?.length);
  }

  async isCancellationRequested(runId: string): Promise<boolean> {
    const rows = (await this.dataSource.query(`SELECT status FROM cloud_run WHERE id = $1`, [runId])) as Array<{ status: CloudRunState }>;
    return rows[0]?.status === 'cancel_requested';
  }

  async transition(runId: string, attemptId: string, runnerId: string, next: CloudRunState): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(`SELECT status FROM cloud_run WHERE id = $1 FOR UPDATE`, [runId])) as Array<{ status: CloudRunState }>;
      const current = rows[0]?.status;
      if (!current) throw new Error('Cloud run not found');
      assertCloudRunTransition(current, next);
      const owned = await manager.query(
        `SELECT id FROM cloud_run_attempt WHERE id = $1 AND "runId" = $2 AND "leaseOwner" = $3 AND status IN ('leased', 'running') AND "leaseExpiresAt" > now()`,
        [attemptId, runId, runnerId],
      );
      if (!Array.isArray(owned) || !owned.length) throw new Error('Runner does not own the attempt lease');
      await manager.query(`UPDATE cloud_run SET status = $1 WHERE id = $2`, [next, runId]);
      await manager.query(`UPDATE cloud_run_attempt SET status = $1 WHERE id = $2`, [next === 'running' ? 'running' : 'leased', attemptId]);
      await this.appendEvent(manager, runId, next, { runnerId, attemptId });
    });
    await this.cloudTasks.syncFromRunStatus(runId, next);
  }

  async complete(
    runId: string,
    attemptId: string,
    runnerId: string,
    status: CloudTerminalState,
    outcome: Record<string, unknown>,
    usage: Record<string, number>,
  ): Promise<void> {
    const billing = await this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(`SELECT status, "tenantId", "idempotencyKey" FROM cloud_run WHERE id = $1 FOR UPDATE`, [runId])) as Array<{
        status: CloudRunState;
        tenantId: string;
        idempotencyKey: string;
      }>;
      const current = rows[0]?.status;
      const tenantId = rows[0]?.tenantId;
      if (!current || !tenantId) throw new Error('Cloud run not found');
      assertCloudRunTransition(current, status);
      const attemptResult = await manager.query(
        `UPDATE cloud_run_attempt SET status = $1, "terminalAt" = now()
          WHERE id = $2 AND "runId" = $3 AND "leaseOwner" = $4 AND status IN ('leased', 'running') AND "leaseExpiresAt" > now()
          RETURNING id, "startedAt", "terminalAt"`,
        [status, attemptId, runId, runnerId],
      );
      const attempt = unwrapRows<{
        id: string;
        startedAt: Date;
        terminalAt: Date;
      }>(attemptResult)[0];
      if (!attempt) throw new Error('Runner does not own the attempt lease');
      const durationMs = Math.max(0, Math.floor(new Date(attempt.terminalAt).getTime() - new Date(attempt.startedAt).getTime()));
      const normalizedUsage = { ...usage, durationMs };
      await manager.query(`UPDATE cloud_run_attempt SET usage = $1 WHERE id = $2`, [JSON.stringify(normalizedUsage), attemptId]);
      await manager.query(`UPDATE cloud_run SET status = $1, outcome = $2, "terminalAt" = now() WHERE id = $3`, [status, JSON.stringify(outcome), runId]);
      await this.appendEvent(manager, runId, status, {
        runnerId,
        attemptId,
        outcome,
        usage: normalizedUsage,
      });
      await manager.query(
        `UPDATE billing_quota_reservation SET status = 'released', "releasedAt" = now()
          WHERE "tenantId" = $1 AND "idempotencyKey" = $2 AND resource = 'cloud_run' AND status = 'active'`,
        [tenantId, rows[0]!.idempotencyKey],
      );
      return { tenantId, durationMs, occurredAt: new Date(attempt.terminalAt) };
    });
    await this.billing.recordAttemptCompute({
      attemptId,
      runId,
      tenantId: billing.tenantId,
      durationMs: billing.durationMs,
      occurredAt: billing.occurredAt,
    });
    await this.cloudTasks.syncFromRunStatus(runId, status, outcome);
  }

  async recordModelUsage(runId: string, attemptId: string, runnerId: string, call: number, usage: Record<string, number>): Promise<void> {
    if (!Number.isSafeInteger(call) || call < 1) throw new Error('Invalid model call sequence');
    const input = usage.prompt_tokens ?? usage.input_tokens ?? usage.inputTokens ?? 0;
    const output = usage.completion_tokens ?? usage.output_tokens ?? usage.outputTokens ?? 0;
    const metrics = [
      { metric: 'input_tokens', quantity: input },
      { metric: 'output_tokens', quantity: output },
    ].filter(({ quantity }) => Number.isSafeInteger(quantity) && quantity > 0);
    if (!metrics.length) return;
    await this.dataSource.query(
      `INSERT INTO billing_usage_event ("idempotencyKey","tenantId","runId",metric,quantity,"occurredAt",metadata)
       SELECT 'attempt:' || a.id::text || ':model:' || $4::int::text || ':' || m.metric,
              r."tenantId", r.id, m.metric, m.quantity, now(),
              json_build_object('attemptId', a.id, 'modelCall', $4::int)::text
         FROM cloud_run_attempt a JOIN cloud_run r ON r.id=a."runId"
        CROSS JOIN jsonb_to_recordset($5::jsonb) AS m(metric text, quantity bigint)
        WHERE a.id=$2 AND r.id=$1 AND a."leaseOwner"=$3
       ON CONFLICT ("idempotencyKey") DO NOTHING`,
      [runId, attemptId, runnerId, call, JSON.stringify(metrics)],
    );
  }

  async recoverStale(now = new Date()): Promise<number> {
    const scope = runnerTrustScope();
    if (process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true' || !scope.tenantIds.length || !scope.artifactDigests.length) return 0;
    return this.dataSource.transaction(async (manager) => {
      // Match complete/cancel lock order: run before attempt. Bounded batches avoid a recovery sweep monopolizing the worker.
      const runs = await manager.query(
        `SELECT r.id, r.status, r."tenantId", r."idempotencyKey" FROM cloud_run r
        WHERE r."tenantId"::text = ANY($2::text[]) AND r."artifactDigest" = ANY($3::text[])
          AND r.status IN ('claimed','provisioning','running','cancel_requested')
          AND EXISTS (SELECT 1 FROM cloud_run_attempt a WHERE a."runId"=r.id AND a.status IN ('leased','running') AND a."leaseExpiresAt" <= $1)
        ORDER BY r."createdAt", r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED`,
        [now, scope.tenantIds, scope.artifactDigests],
      );
      let recovered = 0;
      for (const run of runs) {
        const attempts = await manager.query(
          `UPDATE cloud_run_attempt SET status='stale', "terminalAt"=$1, "errorCode"='LEASE_EXPIRED'
          WHERE "runId"=$2 AND status IN ('leased','running') AND "leaseExpiresAt" <= $1 RETURNING id`,
          [now, run.id],
        );
        if (!unwrapRows<{ id: string }>(attempts).length) continue;
        if (run.status === 'cancel_requested') {
          const outcome = {
            code: 'RUN_CANCELLED',
            reason: 'LEASE_EXPIRED_AFTER_CANCELLATION',
          };
          await manager.query(`UPDATE cloud_run SET status='cancelled', "terminalAt"=$1, outcome=$2 WHERE id=$3`, [now, JSON.stringify(outcome), run.id]);
          await manager.query(
            `UPDATE billing_quota_reservation SET status='released', "releasedAt"=$1
            WHERE "tenantId"=$2 AND "idempotencyKey"=$3 AND resource='cloud_run' AND status='active'`,
            [now, run.tenantId, run.idempotencyKey],
          );
          await manager.query(
            `UPDATE cloud_task SET status='cancelled', "terminalAt"=$1, "updatedAt"=$1, output=$2
            WHERE "cloudRunId"=$3 AND "tenantId"=$4`,
            [now, JSON.stringify(outcome), run.id, run.tenantId],
          );
          await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [run.id]);
          await this.appendEvent(manager, run.id, 'cancelled', outcome);
        } else {
          await manager.query(`UPDATE cloud_run SET status='queued' WHERE id=$1`, [run.id]);
        }
        recovered++;
      }
      return recovered;
    });
  }

  private toEnvelope(row: ClaimRow): CloudJobEnvelope {
    const limits = (row.policy?.limits ?? {}) as Record<string, unknown>;
    const correlationId = typeof row.trigger?.correlationId === 'string' ? row.trigger.correlationId : row.runId;
    return {
      schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
      runId: row.runId,
      tenantId: row.tenantId,
      deploymentRevisionId: row.deploymentRevisionId,
      artifactDigest: row.artifactDigest,
      inputRef: row.inputRef,
      workloadSecretTokenRef: null,
      limits: {
        deadline: new Date(Date.now() + Number(limits.durationMs ?? 300_000)).toISOString(),
        durationMs: Number(limits.durationMs ?? 300_000),
        memoryMiB: Number(limits.memoryMiB ?? 512),
        cpuMillis: Number(limits.cpuMillis ?? 1_000),
        allowedHosts: Array.isArray(limits.allowedHosts) ? limits.allowedHosts.map(String) : [],
      },
      priority: row.priority,
      correlationId,
    };
  }

  private async appendEvent(
    manager: {
      query: (query: string, parameters?: unknown[]) => Promise<unknown>;
    },
    runId: string,
    type: string,
    payload: unknown,
  ) {
    await manager.query(
      `INSERT INTO cloud_run_event (id, "runId", sequence, type, payload, "occurredAt")
       SELECT $1, $2, COALESCE(MAX(sequence), 0) + 1, $3, $4, now() FROM cloud_run_event WHERE "runId" = $2`,
      [randomUUID(), runId, type, JSON.stringify(payload)],
    );
  }
}

function unwrapRows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) return [];
  return Array.isArray(result[0]) ? (result[0] as T[]) : (result as T[]);
}
