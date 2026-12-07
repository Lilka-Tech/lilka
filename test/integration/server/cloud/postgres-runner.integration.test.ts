import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { CloudDataLifecycleService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-data-lifecycle.service';
import { CloudOperationsService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-operations.service';
import { CloudRunBillingService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-run-billing.service';
import { CloudUsageLedgerAdapter } from '@/server/apps/coding-agents/cloud/outbound/cloud-usage-ledger.adapter';
import type { CloudTaskProjectionService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task-projection.service';
import { TypeOrmRunnerJobRepository } from '@/server/apps/coding-agents/runner/outbound/typeorm-runner-job.repository';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;

suite('PostgreSQL runner coordination', () => {
  let dataSource: DataSource;
  const ids = {
    user: randomUUID(),
    tenant: randomUUID(),
    artifact: randomUUID(),
    deployment: randomUUID(),
    revision: randomUUID(),
    run: randomUUID(),
    outbox: randomUUID(),
    userB: randomUUID(),
    tenantB: randomUUID(),
    deploymentB: randomUUID(),
    revisionB: randomUUID(),
  };

  const trustKeys = ['RUNNER_TRUSTED_TENANT_IDS', 'RUNNER_TRUSTED_ARTIFACT_DIGESTS', 'CLOUD_MULTI_TENANT_EXECUTION_ENABLED'] as const;
  const originalTrust = Object.fromEntries(trustKeys.map((key) => [key, process.env[key]]));
  beforeAll(async () => {
    process.env.RUNNER_TRUSTED_TENANT_IDS = `${ids.tenant},${ids.tenantB}`;
    process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = `sha256:${ids.artifact}`;
    process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';
    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      ssl: false,
    });
    await dataSource.initialize();
    await dataSource.query(`INSERT INTO marketplace_user_entity (id, "auth0Id", "displayName", email) VALUES ($1,$2,'Runner Test',$3)`, [
      ids.user,
      `runner-test-${ids.user}`,
      `${ids.user}@test.invalid`,
    ]);
    await dataSource.query(`INSERT INTO api_tenant (id, slug, name, type, "personalOwnerId") VALUES ($1,$2,'Runner Test','personal',$3)`, [
      ids.tenant,
      `runner-${ids.tenant}`,
      ids.user,
    ]);
    await dataSource.query(
      `INSERT INTO cloud_artifact (id,digest,"publisherId",manifest,snapshot,"validationReport",status) VALUES ($1,$2,$3,'{}','{}','{}','approved')`,
      [ids.artifact, `sha256:${ids.artifact}`, ids.user],
    );
    await dataSource.query(`INSERT INTO cloud_deployment (id,"tenantId",name,status) VALUES ($1,$2,'runner-test','active')`, [ids.deployment, ids.tenant]);
    await dataSource.query(
      `INSERT INTO cloud_deployment_revision (id,"deploymentId","tenantId",revision,"artifactDigest","targetKind",policy,bindings) VALUES ($1,$2,$3,1,$4,'agent','{}','{}')`,
      [ids.revision, ids.deployment, ids.tenant, `sha256:${ids.artifact}`],
    );
    await dataSource.query(`UPDATE cloud_deployment SET "activeRevisionId"=$1 WHERE id=$2`, [ids.revision, ids.deployment]);
    await dataSource.query(`INSERT INTO marketplace_user_entity (id, "auth0Id", "displayName", email) VALUES ($1,$2,'Runner Test B',$3)`, [
      ids.userB,
      `runner-test-${ids.userB}`,
      `${ids.userB}@test.invalid`,
    ]);
    await dataSource.query(`INSERT INTO api_tenant (id, slug, name, type, "personalOwnerId") VALUES ($1,$2,'Runner Test B','personal',$3)`, [
      ids.tenantB,
      `runner-${ids.tenantB}`,
      ids.userB,
    ]);
    await dataSource.query(`INSERT INTO cloud_deployment (id,"tenantId",name,status) VALUES ($1,$2,'runner-test-b','active')`, [ids.deploymentB, ids.tenantB]);
    await dataSource.query(
      `INSERT INTO cloud_deployment_revision (id,"deploymentId","tenantId",revision,"artifactDigest","targetKind",policy,bindings) VALUES ($1,$2,$3,1,$4,'agent','{}','{}')`,
      [ids.revisionB, ids.deploymentB, ids.tenantB, `sha256:${ids.artifact}`],
    );
    await dataSource.query(`UPDATE cloud_deployment SET "activeRevisionId"=$1 WHERE id=$2`, [ids.revisionB, ids.deploymentB]);
    await dataSource.query(
      `INSERT INTO cloud_run (id,"tenantId","deploymentId","deploymentRevisionId","artifactDigest","idempotencyKey",trigger,"inputRef",status)
       VALUES ($1,$2,$3,$4,$5,$6,'{}','inline:test','queued')`,
      [ids.run, ids.tenant, ids.deployment, ids.revision, `sha256:${ids.artifact}`, `runner-test:${ids.run}`],
    );
    await dataSource.query(`INSERT INTO cloud_run_outbox (id,"schemaVersion","tenantId","runId","availableAt") VALUES ($1,1,$2,$3,now())`, [
      ids.outbox,
      ids.tenant,
      ids.run,
    ]);
    await dataSource.query(
      `INSERT INTO billing_quota_reservation (id,"idempotencyKey","tenantId",resource,status,"expiresAt") VALUES ($1,$2,$3,'cloud_run','active',now()+interval '5 minutes')`,
      [randomUUID(), `runner-test:${ids.run}`, ids.tenant],
    );
  });

  afterAll(async () => {
    for (const key of trustKeys) {
      const value = originalTrust[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (!dataSource?.isInitialized) return;
    await dataSource.query(`DELETE FROM billing_usage_event WHERE "tenantId" IN ($1,$2)`, [ids.tenant, ids.tenantB]);
    await dataSource.query(`DELETE FROM billing_quota_reservation WHERE "tenantId" IN ($1,$2)`, [ids.tenant, ids.tenantB]);
    await dataSource.query(`DELETE FROM cloud_legal_hold WHERE "tenantId" IN ($1,$2)`, [ids.tenant, ids.tenantB]);
    await dataSource.query(`DELETE FROM cloud_run WHERE id=$1`, [ids.run]);
    await dataSource.query(`UPDATE cloud_deployment SET "activeRevisionId"=NULL WHERE id=$1`, [ids.deploymentB]);
    await dataSource.query(`DELETE FROM cloud_deployment WHERE id=$1`, [ids.deploymentB]);
    await dataSource.query(`UPDATE cloud_deployment SET "activeRevisionId"=NULL WHERE id=$1`, [ids.deployment]);
    await dataSource.query(`DELETE FROM cloud_deployment WHERE id=$1`, [ids.deployment]);
    await dataSource.query(`DELETE FROM cloud_artifact WHERE id=$1`, [ids.artifact]);
    await dataSource.query(`DELETE FROM api_tenant WHERE id=$1`, [ids.tenant]);
    await dataSource.query(`DELETE FROM api_tenant WHERE id=$1`, [ids.tenantB]);
    await dataSource.query(`DELETE FROM marketplace_user_entity WHERE id=$1`, [ids.user]);
    await dataSource.query(`DELETE FROM marketplace_user_entity WHERE id=$1`, [ids.userB]);
    await dataSource.destroy();
  });

  it('gives one runner the lease and persists one terminal outcome', async () => {
    const repository = createRunnerRepository(dataSource);
    const claims = await Promise.all([repository.claimNext('runner-a', 30_000), repository.claimNext('runner-b', 30_000)]);
    const claimed = claims.find(Boolean);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claimed?.job.runId).toBe(ids.run);
    const owner = claims[0] ? 'runner-a' : 'runner-b';
    await repository.transition(ids.run, claimed!.attemptId, owner, 'provisioning');
    await repository.transition(ids.run, claimed!.attemptId, owner, 'running');
    await repository.complete(ids.run, claimed!.attemptId, owner, 'succeeded', { output: 'ok' }, {});
    const [run] = await dataSource.query(`SELECT status,outcome FROM cloud_run WHERE id=$1`, [ids.run]);
    const [attempt] = await dataSource.query(`SELECT id, usage FROM cloud_run_attempt WHERE "runId"=$1`, [ids.run]);
    expect(run.status).toBe('succeeded');
    expect(run.outcome).toEqual({ output: 'ok' });
    expect(attempt.usage.durationMs).toBeGreaterThan(0);
    const [usage] = await dataSource.query(`SELECT metric,quantity FROM billing_usage_event WHERE "runId"=$1`, [ids.run]);
    expect(usage).toMatchObject({ metric: 'compute_ms' });
    expect(Number(usage.quantity)).toBeGreaterThan(0);
    const [reservation] = await dataSource.query(`SELECT status, "releasedAt" FROM billing_quota_reservation WHERE "idempotencyKey"=$1`, [
      `runner-test:${ids.run}`,
    ]);
    expect(reservation.status).toBe('released');
    expect(reservation.releasedAt).toBeTruthy();
    const maintenance = new CloudOperationsService(dataSource, {} as never);
    const reconciled = await maintenance.runMaintenance();
    expect(reconciled.releasedReservations).toBe(0);
    expect(reconciled.reconciledUsage).toBe(0);
    const audit = await dataSource.query(
      `SELECT action,details FROM cloud_audit_event WHERE "tenantId"=$1 AND action='cloud.reconciliation.corrected' ORDER BY "createdAt"`,
      [ids.tenant],
    );
    expect(audit.some((row: { details: { kind: string } }) => row.details.kind === 'reservation_released')).toBe(false);
    expect(audit.some((row: { details: { kind: string; alert?: boolean } }) => row.details.kind === 'usage_recovered')).toBe(false);
  });

  it('dead-letters an incompatible job schema without claiming it', async () => {
    const runId = randomUUID();
    await dataSource.query(
      `INSERT INTO cloud_run (id,"tenantId","deploymentId","deploymentRevisionId","artifactDigest","idempotencyKey",trigger,"inputRef",status)
       VALUES ($1,$2,$3,$4,$5,$6,'{}','inline:test','queued')`,
      [runId, ids.tenant, ids.deployment, ids.revision, `sha256:${ids.artifact}`, `runner-schema:${runId}`],
    );
    await dataSource.query(`INSERT INTO cloud_run_outbox (id,"schemaVersion","tenantId","runId","availableAt") VALUES ($1,999,$2,$3,now())`, [
      randomUUID(),
      ids.tenant,
      runId,
    ]);
    const repository = createRunnerRepository(dataSource);
    expect(await repository.claimNext('runner-schema', 30_000)).toBeNull();
    const [run] = await dataSource.query(`SELECT status,outcome FROM cloud_run WHERE id=$1`, [runId]);
    const [outbox] = await dataSource.query(`SELECT "deadLetteredAt" FROM cloud_run_outbox WHERE "runId"=$1`, [runId]);
    expect(run.status).toBe('failed');
    expect(run.outcome.code).toBe('JOB_SCHEMA_INCOMPATIBLE');
    expect(outbox.deadLetteredAt).toBeInstanceOf(Date);
    await dataSource.query(`DELETE FROM cloud_run WHERE id=$1`, [runId]);
  });

  it('prefers a tenant that has not recently received a lease', async () => {
    const runA = randomUUID();
    const runB = randomUUID();
    for (const input of [
      {
        run: runA,
        tenant: ids.tenant,
        deployment: ids.deployment,
        revision: ids.revision,
      },
      {
        run: runB,
        tenant: ids.tenantB,
        deployment: ids.deploymentB,
        revision: ids.revisionB,
      },
    ]) {
      await dataSource.query(
        `INSERT INTO cloud_run (id,"tenantId","deploymentId","deploymentRevisionId","artifactDigest","idempotencyKey",trigger,"inputRef",status)
         VALUES ($1,$2,$3,$4,$5,$6,'{}','inline:test','queued')`,
        [input.run, input.tenant, input.deployment, input.revision, `sha256:${ids.artifact}`, `runner-fair:${input.run}`],
      );
      await dataSource.query(`INSERT INTO cloud_run_outbox (id,"schemaVersion","tenantId","runId","availableAt") VALUES ($1,1,$2,$3,now())`, [
        randomUUID(),
        input.tenant,
        input.run,
      ]);
    }
    const repository = createRunnerRepository(dataSource);
    const claimed = await repository.claimNext('runner-fair', 30_000);
    expect(claimed?.job.tenantId).toBe(ids.tenantB);
    await dataSource.query(`DELETE FROM cloud_run WHERE id IN ($1,$2)`, [runA, runB]);
  });

  it('exports only the requested tenant and excludes secret hashes', async () => {
    const lifecycle = new CloudDataLifecycleService(dataSource, {} as never);
    const exported = await lifecycle.exportTenant(ids.tenant);
    const serialized = JSON.stringify(exported);
    expect(serialized).toContain(ids.tenant);
    expect(serialized).not.toContain(ids.tenantB);
    expect(serialized).not.toContain('secretHash');
  });

  it('deletes operational data while preserving financial records', async () => {
    const userId = randomUUID();
    const tenantId = randomUUID();
    await dataSource.query(`INSERT INTO marketplace_user_entity (id,"auth0Id","displayName",email) VALUES ($1,$2,'Delete Test',$3)`, [
      userId,
      `delete-${userId}`,
      `${userId}@test.invalid`,
    ]);
    await dataSource.query(`INSERT INTO api_tenant (id,slug,name,type,"personalOwnerId") VALUES ($1,$2,'Delete Test','personal',$3)`, [
      tenantId,
      `delete-${tenantId}`,
      userId,
    ]);
    const usageId = randomUUID();
    await dataSource.query(`INSERT INTO billing_usage_event (id,"idempotencyKey","tenantId",metric,quantity,"occurredAt") VALUES ($1,$2,$3,'run',1,now())`, [
      usageId,
      `delete:${usageId}`,
      tenantId,
    ]);
    const previousGrace = process.env.CLOUD_DELETION_GRACE_DAYS;
    process.env.CLOUD_DELETION_GRACE_DAYS = '0';
    const lifecycle = new CloudDataLifecycleService(dataSource, {
      delete: async () => undefined,
    } as never);
    const request = await lifecycle.requestDeletion(tenantId, `user:${userId}`, tenantId);
    expect(request.status).toBe('pending');
    expect(await lifecycle.processDueDeletion()).toBe(true);
    const [tenant] = await dataSource.query(`SELECT status FROM api_tenant WHERE id=$1`, [tenantId]);
    const [usage] = await dataSource.query(`SELECT id FROM billing_usage_event WHERE id=$1`, [usageId]);
    expect(tenant.status).toBe('deleted');
    expect(usage.id).toBe(usageId);
    process.env.CLOUD_DELETION_GRACE_DAYS = previousGrace;
    await dataSource.query(`DELETE FROM cloud_data_deletion_request WHERE "tenantId"=$1`, [tenantId]);
    await dataSource.query(`DELETE FROM billing_usage_event WHERE "tenantId"=$1`, [tenantId]);
    await dataSource.query(`DELETE FROM api_tenant WHERE id=$1`, [tenantId]);
    await dataSource.query(`DELETE FROM marketplace_user_entity WHERE id=$1`, [userId]);
  });

  it('blocks deletion while a legal hold is active', async () => {
    const holdId = randomUUID();
    await dataSource.query(`INSERT INTO cloud_legal_hold (id,"tenantId",reason,"actorId") VALUES ($1,$2,'integration hold','test')`, [holdId, ids.tenant]);
    const lifecycle = new CloudDataLifecycleService(dataSource, {} as never);
    await expect(lifecycle.requestDeletion(ids.tenant, `user:${ids.user}`, ids.tenant)).rejects.toThrow('legal hold');
    await dataSource.query(`UPDATE cloud_legal_hold SET "liftedAt"=now() WHERE id=$1`, [holdId]);
  });
});

function createRunnerRepository(dataSource: DataSource) {
  const cloudTasks = {
    syncFromRunStatus: async () => undefined,
  } as CloudTaskProjectionService;
  const billingRepository = {
    recordUsage: async (input: {
      idempotencyKey: string;
      tenantId: string;
      runId?: string;
      metric: string;
      quantity: number;
      costCents?: number;
      occurredAt: Date;
      metadata?: Record<string, unknown>;
    }) => {
      const existing = await dataSource.query(`SELECT id FROM billing_usage_event WHERE "idempotencyKey"=$1`, [input.idempotencyKey]);
      if (existing.length) return 'duplicate' as const;
      await dataSource.query(
        `INSERT INTO billing_usage_event (id,"idempotencyKey","tenantId","runId",metric,quantity,"costCents","occurredAt",metadata,"recordedAt")
         VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,now())`,
        [
          input.idempotencyKey,
          input.tenantId,
          input.runId ?? null,
          input.metric,
          input.quantity,
          input.costCents ?? 0,
          input.occurredAt,
          JSON.stringify(input.metadata ?? null),
        ],
      );
      return 'created' as const;
    },
    aggregateUsage: async () => ({}),
  } as BillingRepository;
  const billing = new CloudRunBillingService(new CloudUsageLedgerAdapter(new UsageLedgerService(billingRepository)));
  return new TypeOrmRunnerJobRepository(dataSource, cloudTasks, billing);
}
