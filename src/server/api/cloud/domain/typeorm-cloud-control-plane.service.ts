import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { CLOUD_JOB_SCHEMA_VERSION } from '@/server/shared/cloud/cloud-job.contract';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from './entities/cloud-execution.entity';

@Injectable()
export class TypeOrmCloudControlPlaneService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly quota: QuotaService,
    @InjectRepository(CloudArtifactEntity) private readonly artifacts: Repository<CloudArtifactEntity>,
    @InjectRepository(CloudDeploymentEntity) private readonly deployments: Repository<CloudDeploymentEntity>,
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudRunEntity) private readonly runs: Repository<CloudRunEntity>,
    @InjectRepository(CloudRunEventEntity) private readonly events: Repository<CloudRunEventEntity>,
    @InjectRepository(CloudRunArtifactEntity) private readonly runArtifacts: Repository<CloudRunArtifactEntity>,
  ) {}

  listDeployments(tenantId: string) {
    return this.deployments.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }

  createDeployment(tenantId: string, name: string) {
    const normalized = name.trim();
    if (!normalized || normalized.length > 100) throw new BadRequestException('Deployment name must contain 1-100 characters');
    return this.deployments.save(this.deployments.create({ tenantId, name: normalized, status: 'draft', activeRevisionId: null }));
  }

  async updateDeployment(tenantId: string, id: string, input: { name?: string; status?: 'active' | 'inactive' }) {
    const deployment = await this.requireDeployment(tenantId, id);
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name || name.length > 100) throw new BadRequestException('Deployment name must contain 1-100 characters');
      deployment.name = name;
    }
    if (input.status === 'inactive') deployment.status = 'inactive';
    if (input.status === 'active') {
      if (!deployment.activeRevisionId) throw new BadRequestException('Deployment has no active revision');
      deployment.status = 'active';
    }
    return this.deployments.save(deployment);
  }

  async createRevision(
    tenantId: string,
    deploymentId: string,
    input: { artifactDigest: string; policy?: Record<string, unknown>; bindings?: Record<string, string> },
  ) {
    await this.requireDeployment(tenantId, deploymentId);
    const artifact = await this.artifacts.findOneBy({ digest: input.artifactDigest, status: 'approved' });
    if (!artifact || artifact.suspendedAt) throw new BadRequestException('Approved cloud artifact not found');
    const current = await this.revisions.maximum('revision', { deploymentId });
    const targetKind = String((artifact.manifest as { target?: { kind?: unknown } }).target?.kind ?? '');
    if (targetKind !== 'agent' && targetKind !== 'agency') throw new BadRequestException('Artifact target is invalid');
    return this.revisions.save(
      this.revisions.create({
        deploymentId,
        tenantId,
        revision: Number(current ?? 0) + 1,
        artifactDigest: artifact.digest,
        targetKind,
        policy: input.policy ?? {},
        bindings: input.bindings ?? {},
      }),
    );
  }

  async activateRevision(tenantId: string, deploymentId: string, revisionId: string) {
    const deployment = await this.requireDeployment(tenantId, deploymentId);
    const revision = await this.revisions.findOneBy({ id: revisionId, deploymentId, tenantId });
    if (!revision) throw new NotFoundException('Deployment revision not found');
    deployment.activeRevisionId = revision.id;
    deployment.status = 'active';
    return this.deployments.save(deployment);
  }

  listRuns(tenantId: string) {
    return this.runs.find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  async getRun(tenantId: string, runId: string) {
    const run = await this.runs.findOneBy({ id: runId, tenantId });
    if (!run) throw new NotFoundException('Cloud run not found');
    return run;
  }

  async createRun(tenantId: string, input: { deploymentId: string; idempotencyKey: string; payload: unknown }) {
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new BadRequestException('A valid Idempotency-Key header is required');
    const existing = await this.runs.findOneBy({ tenantId, idempotencyKey: input.idempotencyKey });
    if (existing) return existing;
    const deployment = await this.requireDeployment(tenantId, input.deploymentId);
    if (deployment.status !== 'active' || !deployment.activeRevisionId) throw new BadRequestException('Deployment is not active');
    const revision = await this.revisions.findOneBy({ id: deployment.activeRevisionId, tenantId });
    if (!revision) throw new BadRequestException('Active deployment revision not found');
    await this.quota.reserveCloudRun(tenantId, input.idempotencyKey);
    try {
      const runId = randomUUID();
      await this.dataSource.transaction(async (manager) => {
        const duplicate = await manager.findOneBy(CloudRunEntity, { tenantId, idempotencyKey: input.idempotencyKey });
        if (duplicate) return;
        const digest = createHash('sha256').update(JSON.stringify(input.payload)).digest('hex');
        await manager.save(
          manager.create(CloudRunEntity, {
            id: runId,
            tenantId,
            deploymentId: deployment.id,
            deploymentRevisionId: revision.id,
            artifactDigest: revision.artifactDigest,
            idempotencyKey: input.idempotencyKey,
            trigger: { type: 'api', payload: input.payload },
            inputRef: `inline:sha256:${digest}`,
            status: 'queued',
          }),
        );
        await manager.save(
          manager.create(CloudRunOutboxEntity, {
            schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
            tenantId,
            runId,
            priority: 0,
            availableAt: new Date(),
            attempts: 0,
          }),
        );
      });
      return this.runs.findOneByOrFail({ tenantId, idempotencyKey: input.idempotencyKey });
    } catch (error) {
      await this.quota.releaseCloudRun(input.idempotencyKey);
      throw error;
    }
  }

  async cancelRun(tenantId: string, runId: string) {
    const run = await this.getRun(tenantId, runId);
    if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) return run;
    run.status = 'cancel_requested';
    run.cancelRequestedAt = new Date();
    return this.runs.save(run);
  }

  async retryRun(tenantId: string, runId: string, idempotencyKey: string) {
    if (!idempotencyKey.trim() || idempotencyKey.length > 200) throw new BadRequestException('A valid Idempotency-Key header is required');
    const run = await this.getRun(tenantId, runId);
    if (!['failed', 'timed_out', 'cancelled'].includes(run.status)) throw new BadRequestException('Only terminal unsuccessful runs can be retried');
    return this.createRun(tenantId, { deploymentId: run.deploymentId, idempotencyKey, payload: { retryOfRunId: run.id, inputRef: run.inputRef } });
  }

  async listEvents(tenantId: string, runId: string) {
    await this.getRun(tenantId, runId);
    return this.events.find({ where: { runId }, order: { sequence: 'ASC' } });
  }

  async listArtifacts(tenantId: string, runId: string) {
    await this.getRun(tenantId, runId);
    return this.runArtifacts.find({ where: { tenantId, runId }, order: { name: 'ASC' } });
  }

  private async requireDeployment(tenantId: string, id: string) {
    const deployment = await this.deployments.findOneBy({ id, tenantId });
    if (!deployment) throw new NotFoundException('Cloud deployment not found');
    return deployment;
  }
}
