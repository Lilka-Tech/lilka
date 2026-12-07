/** Real PostgreSQL expired-lease cancellation recovery. Isolated runs only. */
import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { API_ENTITIES } from '@/server/api/database/entities.registry';
import { CloudRunAttemptEntity, CloudRunEntity, CloudRunOutboxEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { TypeOrmCloudControlPlaneService } from '@/server/apps/coding-agents/cloud/domain/typeorm-cloud-control-plane.service';
import { CloudTaskEntity } from '@/server/apps/coding-agents/cloud-tasks/domain/entities/cloud-task.entity';
import { TypeOrmRunnerJobRepository } from '@/server/apps/coding-agents/runner/outbound/typeorm-runner-job.repository';

const dir = process.env.CLOUD_FIXTURE_OUTPUT ?? '/validation';
const plan = await Bun.file(`${dir}/fixture-plan.json`).json();
if (plan.fixture !== true) throw Error('Fixture required');
const db = await new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: API_ENTITIES,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
}).initialize();
const ids: string[] = [];
const svc = Object.assign(Object.create(TypeOrmCloudControlPlaneService.prototype), {
  dataSource: db,
  cloudTasks: { syncFromRunStatus: async () => null },
}) as TypeOrmCloudControlPlaneService;
const jobs = new TypeOrmRunnerJobRepository(db, {} as any, {} as any);
process.env.RUNNER_TRUSTED_TENANT_IDS = plan.tenantId;
const revision = await db.query('SELECT "artifactDigest" FROM cloud_deployment_revision WHERE id=$1', [plan.ids.revision]);
process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = revision[0].artifactDigest;
async function seed(status = 'queued') {
  const id = randomUUID();
  ids.push(id);
  const source = await db.getRepository(CloudRunEntity).findOneByOrFail({ tenantId: plan.tenantId, status: 'succeeded' });
  await db.getRepository(CloudRunEntity).save({
    ...source,
    id,
    idempotencyKey: `qa-cancel-probe:${id}`,
    status,
    outcome: null,
    terminalAt: null,
    cancelRequestedAt: null,
  });
  await db.getRepository(CloudRunOutboxEntity).save({
    schemaVersion: 1,
    tenantId: plan.tenantId,
    runId: id,
    availableAt: new Date(),
  });
  await db.getRepository(CloudTaskEntity).save({
    tenantId: plan.tenantId,
    projectId: plan.projectId,
    agencyId: plan.ids.agency,
    cloudRunId: id,
    status: 'pending',
    trigger: { fixture: true },
  });
  await db.query(
    'INSERT INTO billing_quota_reservation (id,"idempotencyKey","tenantId",resource,status,"expiresAt") VALUES ($1,$2,$3,\'cloud_run\',\'active\',now()+interval \'1 hour\')',
    [randomUUID(), `qa-cancel-probe:${id}`, plan.tenantId],
  );
  return id;
}
async function expired(runId: string, expiresAt = new Date(Date.now() - 10000)) {
  await db.getRepository(CloudRunAttemptEntity).save({
    runId,
    number: 1,
    status: 'running',
    leaseOwner: 'qa-recovery',
    leaseExpiresAt: expiresAt,
    startedAt: new Date(Date.now() - 20000),
  });
}
try {
  const cancelled = await seed('cancel_requested');
  await expired(cancelled);
  const normal = await seed('running');
  await expired(normal);
  const outsider = await seed('cancel_requested');
  await expired(outsider);
  await db.getRepository(CloudRunEntity).update({ id: outsider }, { artifactDigest: 'sha256:outside-trusted-fixture' });
  const active = await seed('cancel_requested');
  await expired(active, new Date(Date.now() + 60000));
  // Recovery must skip a run owned by another transaction rather than invert complete's run→attempt locks.
  const blocker = db.createQueryRunner();
  await blocker.connect();
  await blocker.startTransaction();
  await blocker.query('SELECT id FROM cloud_run WHERE id=$1 FOR UPDATE', [cancelled]);
  try {
    assert.equal(await jobs.recoverStale(), 1);
  } finally {
    await blocker.rollbackTransaction();
    await blocker.release();
  }
  assert.equal((await db.getRepository(CloudRunEntity).findOneByOrFail({ id: normal })).status, 'queued');
  assert.equal(await jobs.recoverStale(), 1);
  assert.equal(await jobs.recoverStale(), 0);
  assert.equal((await db.getRepository(CloudRunEntity).findOneByOrFail({ id: cancelled })).status, 'cancelled');
  assert.equal((await db.getRepository(CloudRunEntity).findOneByOrFail({ id: outsider })).status, 'cancel_requested');
  assert.equal((await db.getRepository(CloudRunEntity).findOneByOrFail({ id: active })).status, 'cancel_requested');
  const task = await db.getRepository(CloudTaskEntity).findOneByOrFail({ cloudRunId: cancelled });
  assert.equal(task.status, 'cancelled');
  const reservation = await db.query('SELECT status,"releasedAt" FROM billing_quota_reservation WHERE "idempotencyKey"=$1', [`qa-cancel-probe:${cancelled}`]);
  assert.equal(reservation[0].status, 'released');
  assert.ok(reservation[0].releasedAt);
  const events = await db.query('SELECT type FROM cloud_run_event WHERE "runId"=$1', [cancelled]);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'cancelled');
  const stale = await db.getRepository(CloudRunAttemptEntity).findOneByOrFail({ runId: cancelled });
  assert.equal(stale.status, 'stale');
  console.log(
    JSON.stringify({
      postgres: true,
      staleCancellationTerminal: true,
      quotaReleased: true,
      taskProjected: true,
      oneTerminalEvent: true,
      repeatRecoveryIdempotent: true,
      normalStaleRequeued: true,
      outsideTrustUntouched: true,
      unexpiredUntouched: true,
      lockedRunSkipped: true,
    }),
  );
} finally {
  for (const id of ids) {
    await db.query('DELETE FROM billing_quota_reservation WHERE "idempotencyKey"=$1', [`qa-cancel-probe:${id}`]);
    await db.query('DELETE FROM cloud_task WHERE "cloudRunId"=$1', [id]);
    await db.query('DELETE FROM cloud_run WHERE id=$1', [id]);
  }
  await db.destroy();
}
