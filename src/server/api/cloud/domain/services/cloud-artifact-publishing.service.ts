import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CloudManifest } from '../cloud-manifest';
import { CloudPackageValidator } from '../cloud-package-validator';
import { CloudSnapshotBuilder, type SnapshotAgencySource, type SnapshotAgentSource } from '../cloud-snapshot.builder';
import { CloudArtifactEntity } from '../entities/cloud-execution.entity';
import { CloudAuditEventEntity } from '../entities/operations.entity';

type PublishSource = { kind: 'agent'; value: SnapshotAgentSource } | { kind: 'agency'; value: SnapshotAgencySource };

@Injectable()
export class CloudArtifactPublishingService {
  private readonly builder = new CloudSnapshotBuilder();
  private readonly validator = new CloudPackageValidator();
  constructor(
    @InjectRepository(CloudArtifactEntity) private readonly artifacts: Repository<CloudArtifactEntity>,
    @InjectRepository(CloudAuditEventEntity) private readonly audit: Repository<CloudAuditEventEntity>,
  ) {}

  async publish(
    tenantId: string,
    actorId: string,
    input: { manifest: CloudManifest; source: PublishSource; sourceVersion: string },
  ): Promise<CloudArtifactEntity> {
    const provenance = { publisherId: tenantId, sourceVersion: input.sourceVersion, createdAt: new Date().toISOString() };
    const snapshot =
      input.source.kind === 'agent'
        ? this.builder.buildAgent(input.manifest, input.source.value, provenance)
        : this.builder.buildAgency(input.manifest, input.source.value, provenance);
    const existing = await this.artifacts.findOneBy({ digest: snapshot.digest });
    if (existing) return existing;
    const validation = this.validator.validate(snapshot);
    const artifact = await this.artifacts.save(
      this.artifacts.create({
        digest: snapshot.digest,
        publisherId: tenantId,
        manifest: snapshot.snapshot.manifest as unknown as Record<string, unknown>,
        snapshot: snapshot.snapshot as unknown as Record<string, unknown>,
        validationReport: validation.report as unknown as Record<string, unknown>,
        status: validation.status,
        suspendedAt: null,
      }),
    );
    await this.record(tenantId, actorId, 'cloud_artifact.published', { digest: artifact.digest, status: artifact.status });
    return artifact;
  }

  async get(tenantId: string, digest: string): Promise<CloudArtifactEntity> {
    const artifact = await this.artifacts.findOneBy({ digest, publisherId: tenantId });
    if (!artifact) throw new NotFoundException('Cloud artifact not found');
    return artifact;
  }

  async review(
    tenantId: string,
    actorId: string,
    digest: string,
    status: 'approved' | 'rejected' | 'quarantined',
    reason: string,
  ): Promise<CloudArtifactEntity> {
    if (!reason.trim()) throw new BadRequestException('Review reason is required');
    const artifact = await this.get(tenantId, digest);
    artifact.status = status;
    artifact.validationReport = {
      ...artifact.validationReport,
      manualReview: { actorId, reason: reason.trim(), status, reviewedAt: new Date().toISOString() },
    };
    await this.artifacts.save(artifact);
    await this.record(tenantId, actorId, 'cloud_artifact.reviewed', { digest, status, reason: reason.trim() });
    return artifact;
  }

  private async record(tenantId: string, actorId: string, action: string, details: Record<string, unknown>) {
    await this.audit.save(this.audit.create({ tenantId, correlationId: randomUUID(), actorId, action, details }));
  }
}
