import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { CloudTaskService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task.service';
import { CloudRunBullmqProducer } from '@/server/apps/coding-agents/cloud-tasks/outbound/cloud-run-bullmq.producer';
import { CLOUD_JOB_SCHEMA_VERSION } from '@/server/shared/cloud/cloud-job.contract';
import { CloudRunDispatcher, type CloudRunRequest, DeploymentRevisionReader, TenantLimitReader } from '../domain/cloud-ports';
import { CloudDeploymentEntity, CloudDeploymentRevisionEntity, CloudRunEntity, CloudRunOutboxEntity } from '../domain/entities/cloud-execution.entity';
import { WebhookEndpointEntity } from '../domain/entities/webhook-endpoint.entity';
import { CloudKillSwitchService } from '../domain/services/cloud-kill-switch.service';

@Injectable()
export class TypeOrmDeploymentRevisionReader extends DeploymentRevisionReader {
  constructor(
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudDeploymentEntity) private readonly deployments: Repository<CloudDeploymentEntity>,
  ) {
    super();
  }

  async isActive(tenantId: string, revisionId: string): Promise<boolean> {
    const revision = await this.revisions.findOneBy({ id: revisionId, tenantId });
    if (!revision || revision.targetKind !== 'agency') return false;
    return this.deployments.existsBy({ id: revision.deploymentId, tenantId, activeRevisionId: revisionId, status: 'active' });
  }
}

@Injectable()
export class BillingTenantLimitReader extends TenantLimitReader {
  constructor(
    private readonly entitlements: EntitlementPolicy,
    @InjectRepository(WebhookEndpointEntity) private readonly endpoints: Repository<WebhookEndpointEntity>,
  ) {
    super();
  }

  async assertCanCreateWebhook(tenantId: string): Promise<void> {
    const entitlement = await this.entitlements.require(tenantId, 'webhooks');
    const active = await this.endpoints.countBy({ tenantId, status: 'active' });
    if (active >= entitlement.limits.webhookEndpoints) throw new BadRequestException('Webhook endpoint quota exceeded');
  }

  async assertCanUseWebhook(tenantId: string): Promise<void> {
    await this.entitlements.require(tenantId, 'webhooks');
  }
}

@Injectable()
export class TypeOrmCloudRunDispatcher extends CloudRunDispatcher {
  constructor(
    private readonly dataSource: DataSource,
    private readonly quota: QuotaService,
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudDeploymentEntity) private readonly deployments: Repository<CloudDeploymentEntity>,
    @InjectRepository(CloudRunEntity) private readonly runs: Repository<CloudRunEntity>,
    private readonly killSwitches: CloudKillSwitchService,
    private readonly cloudTasks: CloudTaskService,
    private readonly bullmq: CloudRunBullmqProducer,
  ) {
    super();
  }

  async enqueue(request: CloudRunRequest): Promise<{ runId: string }> {
    const idempotencyKey = `webhook:${request.deliveryId}`;
    const existing = await this.runs.findOneBy({ tenantId: request.tenantId, idempotencyKey });
    if (existing) {
      await this.cloudTasks.createForRun({
        tenantId: request.tenantId,
        projectId: request.projectId,
        agencyId: request.agencyId,
        cloudRunId: existing.id,
        trigger: existing.trigger,
        status: 'pending',
      });
      return { runId: existing.id };
    }
    const revision = await this.revisions.findOneBy({ id: request.deploymentRevisionId, tenantId: request.tenantId });
    if (!revision) throw new BadRequestException('Deployment revision not found');
    const deployment = await this.deployments.findOneBy({
      id: revision.deploymentId,
      tenantId: request.tenantId,
      activeRevisionId: revision.id,
      status: 'active',
    });
    if (!deployment) throw new BadRequestException('Deployment revision is not active');
    const blocked = await this.dataSource.query(
      `SELECT 1 FROM cloud_artifact a WHERE a.digest = $3 AND (a.status <> 'approved' OR a."suspendedAt" IS NOT NULL)
       UNION ALL SELECT 1 FROM cloud_kill_switch k WHERE k."liftedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > CURRENT_TIMESTAMP)
         AND ((k."scopeType" = 'tenant' AND k."scopeId" = $1) OR (k."scopeType" = 'deployment' AND k."scopeId" = $2)
           OR (k."scopeType" = 'artifact' AND k."scopeId" = $3)) LIMIT 1`,
      [request.tenantId, deployment.id, revision.artifactDigest],
    );
    if (Array.isArray(blocked) && (Array.isArray(blocked[0]) ? blocked[0].length : blocked.length))
      throw new BadRequestException('Cloud execution is blocked by artifact policy or kill switch');
    await this.killSwitches.assertExecutionAllowed({ tenantId: request.tenantId, deploymentId: deployment.id, artifactDigest: revision.artifactDigest });

    await this.quota.reserveWebhookTrigger(request.tenantId, request.deliveryId);
    await this.quota.reserveCloudRun(request.tenantId, idempotencyKey);
    try {
      const runId = randomUUID();
      await this.dataSource.transaction(async (manager) => {
        const duplicate = await manager.findOneBy(CloudRunEntity, { tenantId: request.tenantId, idempotencyKey });
        if (duplicate) return;
        const payloadDigest = createHash('sha256').update(JSON.stringify(request.input)).digest('hex');
        await manager.save(
          manager.create(CloudRunEntity, {
            id: runId,
            tenantId: request.tenantId,
            deploymentId: deployment.id,
            deploymentRevisionId: revision.id,
            artifactDigest: revision.artifactDigest,
            idempotencyKey,
            trigger: { type: 'webhook', sourceId: request.deliveryId, correlationId: request.correlationId, projectId: request.projectId },
            inputRef: `webhook-delivery:${request.deliveryId}:sha256:${payloadDigest}`,
            status: 'queued',
          }),
        );
        await manager.save(
          manager.create(CloudRunOutboxEntity, {
            schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
            tenantId: request.tenantId,
            runId,
            priority: 0,
            availableAt: new Date(),
            attempts: 0,
          }),
        );
      });
      const persisted = await this.runs.findOneByOrFail({ tenantId: request.tenantId, idempotencyKey });
      await this.cloudTasks.createForRun({
        tenantId: request.tenantId,
        projectId: request.projectId,
        agencyId: request.agencyId,
        cloudRunId: persisted.id,
        trigger: persisted.trigger,
        status: 'pending',
      });
      await this.bullmq.enqueue({ runId: persisted.id, tenantId: request.tenantId, deploymentRevisionId: request.deploymentRevisionId, priority: 0 });
      return { runId: persisted.id };
    } catch (error) {
      await this.quota.releaseCloudRun(idempotencyKey);
      throw error;
    }
  }
}
