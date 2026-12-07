/** Real service and claim repository, isolated new runs only. No model/tool execution. */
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
try {
  const id = await seed();
  let locked!: () => void, release!: () => void;
  const lockedPromise = new Promise<void>((r) => (locked = r)),
    releasePromise = new Promise<void>((r) => (release = r));
  const proxy = {
    transaction: (fn: any) =>
      db.transaction((manager) =>
        fn(
          new Proxy(manager, {
            get(target, key) {
              if (key === 'findOne')
                return async (...args: any[]) => {
                  const row = await (target.findOne as any)(...args);
                  locked();
                  await releasePromise;
                  return row;
                };
              const value = (target as any)[key];
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }),
        ),
      ),
  };
  (svc as any).dataSource = proxy;
  const cancellation = svc.cancelRun(plan.tenantId, id);
  await lockedPromise;
  const claim = jobs.claimNext('qa-cancel-probe', 30000);
  await Bun.sleep(50);
  release();
  assert.equal((await cancellation).status, 'cancelled');
  assert.equal(await claim, null);
  assert.equal(await db.getRepository(CloudRunAttemptEntity).countBy({ runId: id }), 0);
  (svc as any).dataSource = db;
  const stuck = await seed('cancel_requested');
  assert.equal((await svc.cancelRun(plan.tenantId, stuck)).status, 'cancelled');
  assert.equal((await svc.cancelRun(plan.tenantId, stuck)).status, 'cancelled');
  const count = await db.query('SELECT count(*)::int n FROM cloud_run_event WHERE "runId"=$1 AND type=\'cancelled\'', [stuck]);
  assert.equal(count[0].n, 1);
  const claimed = await seed();
  const attempt = await jobs.claimNext('qa-cancel-probe', 30000);
  assert.equal(attempt?.job.runId, claimed);
  assert.equal((await svc.cancelRun(plan.tenantId, claimed)).status, 'cancel_requested');
  console.log(
    JSON.stringify({
      postgres: true,
      cancelWinsRaceNoAttempt: true,
      legacyPendingRecovered: true,
      repeatedCancelOneEvent: true,
      claimWinsCooperativeCancellation: true,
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
