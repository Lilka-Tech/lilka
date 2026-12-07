import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProjectRepository } from '@/server/api/projects/domain/repositories/project.repository';
import { CloudModule } from '@/server/apps/coding-agents/cloud/cloud.module';
import {
  CloudDeploymentEntity,
  CloudRunArtifactEntity,
  CloudRunEntity,
  CloudRunEventEntity,
} from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { SecretMetadataEntity } from '@/server/apps/coding-agents/cloud/domain/entities/secret-metadata.entity';
import { WebhookEndpointEntity } from '@/server/apps/coding-agents/cloud/domain/entities/webhook-endpoint.entity';
import { SecretManagementService } from '@/server/apps/coding-agents/cloud/domain/services/secret-management.service';
import { WebhookEndpointService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-endpoint.service';
import { TypeOrmCloudControlPlaneService } from '@/server/apps/coding-agents/cloud/domain/typeorm-cloud-control-plane.service';
import { CloudProjectMembershipContract } from '@/server/apps/coding-agents/cloud-tasks/domain/contracts/cloud-project-membership.contract';
import { createTestApp } from './setup';

let app: INestApplication | undefined;
beforeEach(() => {
  process.env.CLOUD_BACKGROUND_JOBS_ENABLED = 'false';
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  delete process.env.CLOUD_BACKGROUND_JOBS_ENABLED;
});

describe('multi-resource tenant isolation harness', () => {
  test('known foreign IDs do not expose deployments, runs, streams, artifacts, secrets or webhooks', async () => {
    const testApp = await createTestApp(
      [CloudModule],
      [
        {
          provide: ProjectRepository,
          useValue: {
            findById: async () => null,
            findMember: async () => null,
            findByMemberId: async () => [],
          },
        },
        {
          provide: CloudProjectMembershipContract,
          useValue: {
            assertValidProjectId: () => {},
            assertProjectInTenant: async () => {},
            assertProjectMember: async () => {},
            assertRunProjectAccess: async () => {},
            listMemberProjectIds: async () => new Set<string>(),
          },
        },
      ],
    );
    app = testApp.app;
    const db = testApp.moduleRef.get(DataSource);
    const tenantA = crypto.randomUUID();
    const tenantB = crypto.randomUUID();
    const deployment = await db.getRepository(CloudDeploymentEntity).save({ tenantId: tenantA, name: 'A', status: 'active', activeRevisionId: null });
    const run = await db.getRepository(CloudRunEntity).save({
      tenantId: tenantA,
      deploymentId: deployment.id,
      deploymentRevisionId: crypto.randomUUID(),
      artifactDigest: 'a'.repeat(64),
      idempotencyKey: 'a',
      trigger: {},
      inputRef: 'inline:a',
      status: 'succeeded',
      outcome: null,
      cancelRequestedAt: null,
      terminalAt: new Date(),
    });
    await db.getRepository(CloudRunEventEntity).save({ runId: run.id, sequence: 1, type: 'output', payload: { secret: 'foreign' } });
    await db.getRepository(CloudRunArtifactEntity).save({
      runId: run.id,
      tenantId: tenantA,
      name: 'result',
      objectKey: 'tenant-a/result',
      checksum: 'b'.repeat(64),
      size: 1,
      mimeType: 'text/plain',
      status: 'available',
      expiresAt: null,
    });
    const secret = await db.getRepository(SecretMetadataEntity).save({ tenantId: tenantA, name: 'TOKEN', vaultRef: 'vault://a', version: 1, status: 'active' });
    await db.getRepository(WebhookEndpointEntity).save({
      tenantId: tenantA,
      publicId: 'endpoint-a',
      deploymentRevisionId: crypto.randomUUID(),
      provider: 'generic',
      status: 'active',
      secretHash: 'hash',
      previousSecretHash: null,
      previousSecretExpiresAt: null,
      mapping: {},
      schema: null,
      callback: null,
      retentionDays: 30,
      deletedAt: null,
    });

    const cloud = testApp.moduleRef.get(TypeOrmCloudControlPlaneService);
    expect(await cloud.listDeployments(tenantB)).toEqual([]);
    await expect(cloud.getRun(tenantB, run.id)).rejects.toThrow('Cloud run not found');
    await expect(cloud.listEvents(tenantB, run.id)).rejects.toThrow('Cloud run not found');
    await expect(cloud.listArtifacts(tenantB, run.id)).rejects.toThrow('Cloud run not found');
    const secrets = testApp.moduleRef.get(SecretManagementService);
    expect(await secrets.list(tenantB)).toEqual([]);
    await expect(secrets.rotate(tenantB, 'actor-b', secret.id, 'new')).rejects.toThrow('Secret not found');
    expect(await testApp.moduleRef.get(WebhookEndpointService).list(tenantB)).toEqual([]);
  });
});
