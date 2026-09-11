import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createCloudSnapshot, type CloudManifest, type SnapshotArtifact } from '../cloud-manifest';
import { CloudPackageValidator } from '../cloud-package-validator';
import { CloudSnapshotBuilder, type SnapshotAgencySource, type SnapshotAgentSource } from '../cloud-snapshot.builder';
import { CloudArtifactEntity } from '../entities/cloud-execution.entity';
import { CloudAuditEventEntity } from '../entities/operations.entity';
import { CloudPublishedBundleStore } from '../../outbound/cloud-published-bundle.store';
import { assertValidHarnessBundle, resolveRuntimeFromHarnessBundle, unpackHarnessBundle } from '@/server/shared/cloud/cloud-lilka-bundle';

type PublishSource = { kind: 'agent'; value: SnapshotAgentSource } | { kind: 'agency'; value: SnapshotAgencySource };

@Injectable()
export class CloudArtifactPublishingService {
  private readonly builder = new CloudSnapshotBuilder();
  private readonly validator = new CloudPackageValidator();
  constructor(
    @InjectRepository(CloudArtifactEntity) private readonly artifacts: Repository<CloudArtifactEntity>,
    @InjectRepository(CloudAuditEventEntity) private readonly audit: Repository<CloudAuditEventEntity>,
    @Optional() private readonly bundles: CloudPublishedBundleStore | null,
  ) {}

  async publish(
    tenantId: string,
    actorId: string,
    input: { manifest: CloudManifest; source: PublishSource; sourceVersion: string; bundleBytes?: Uint8Array },
  ): Promise<CloudArtifactEntity> {
    if (input.manifest.target.kind === 'agency' && !input.bundleBytes?.length) {
      throw new BadRequestException('Agency cloud artifacts require a harness bundle');
    }
    const provenance = { publisherId: tenantId, sourceVersion: input.sourceVersion, createdAt: new Date().toISOString() };
    const base =
      input.source.kind === 'agent'
        ? this.builder.buildAgent(input.manifest, input.source.value, provenance)
        : this.builder.buildAgency(input.manifest, input.source.value, provenance);
    const snapshot = await this.attachBundle(tenantId, input.manifest, base, input.bundleBytes);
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
    await this.record(tenantId, actorId, 'cloud_artifact.published', {
      digest: artifact.digest,
      status: artifact.status,
      bundle: snapshot.snapshot.bundle?.checksum ?? null,
    });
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

  private async attachBundle(tenantId: string, manifest: CloudManifest, base: SnapshotArtifact, bundleBytes?: Uint8Array) {
    if (!bundleBytes) {
      if (manifest.target.kind === 'agency') throw new BadRequestException('Agency cloud artifacts require a harness bundle');
      return base;
    }
    if (!this.bundles) throw new BadRequestException('Cloud harness bundle storage is not configured');
    const files = await unpackHarnessBundle(bundleBytes);
    assertValidHarnessBundle(files);
    resolveRuntimeFromHarnessBundle(files, manifest.target);
    const bundle = await this.bundles.put(tenantId, bundleBytes);
    return createCloudSnapshot({
      manifest: base.snapshot.manifest,
      target: base.snapshot.target,
      dependencies: base.snapshot.dependencies,
      provenance: base.snapshot.provenance,
      bundle,
    });
  }

  private async record(tenantId: string, actorId: string, action: string, details: Record<string, unknown>) {
    await this.audit.save(this.audit.create({ tenantId, correlationId: randomUUID(), actorId, action, details }));
  }
}
