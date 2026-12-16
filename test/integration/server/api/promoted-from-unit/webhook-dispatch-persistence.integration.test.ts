import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunEntity,
  CloudRunOutboxEntity,
} from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { CloudKillSwitchEntity } from '@/server/apps/coding-agents/cloud/domain/entities/operations.entity';
import { TypeOrmCloudRunDispatcher } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-control-plane.adapter';

test('webhook dispatcher persists project-bound runs and outbox with portable SQLite readiness and idempotency', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [CloudArtifactEntity, CloudDeploymentEntity, CloudDeploymentRevisionEntity, CloudRunEntity, CloudRunOutboxEntity, CloudKillSwitchEntity],
  }).initialize();
  try {
    const deployments = db.getRepository(CloudDeploymentEntity),
      revisions = db.getRepository(CloudDeploymentRevisionEntity),
      runs = db.getRepository(CloudRunEntity);
    const deployment = await deployments.save({ tenantId: 'tenant', name: 'Fixture', status: 'active' });
    await db
      .getRepository(CloudArtifactEntity)
      .save({ digest: 'digest', publisherId: 'owner', manifest: {}, snapshot: {}, validationReport: {}, status: 'approved' });
    const revision = await revisions.save({
      tenantId: 'tenant',
      deploymentId: deployment.id,
      revision: 1,
      artifactDigest: 'digest',
      targetKind: 'agency',
      policy: {},
      bindings: {},
    });
    await deployments.update(deployment.id, { activeRevisionId: revision.id });
    let reservations = 0;
    const tasks: any[] = [];
    const dispatcher = new TypeOrmCloudRunDispatcher(
      db,
      {
        reserveWebhookTrigger: async () => {},
        reserveCloudRun: async () => {
          reservations++;
        },
        releaseCloudRun: async () => {},
      } as any,
      revisions,
      deployments,
      runs,
      { assertExecutionAllowed: async () => {} } as any,
      {
        createForRun: async (input: any) => {
          tasks.push(input);
        },
      } as any,
      { enqueue: async () => {} } as any,
    );
    const request = {
      tenantId: 'tenant',
      deploymentRevisionId: revision.id,
      deliveryId: 'delivery',
      correlationId: 'correlation',
      input: { message: 'test' },
      projectId: 'project',
      agencyId: 'agency',
    };
    const first = await dispatcher.enqueue(request),
      duplicate = await dispatcher.enqueue(request);
    expect(first.runId).toBe(duplicate.runId);
    expect(reservations).toBe(1);
    expect((await runs.findOneByOrFail({ id: first.runId })).trigger.projectId).toBe('project');
    expect(await db.getRepository(CloudRunOutboxEntity).count()).toBe(1);
    expect(tasks.every((task) => task.projectId === 'project')).toBe(true);
  } finally {
    await db.destroy();
  }
});
