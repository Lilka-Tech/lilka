import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { assertCatalogDownloadAllowed } from '@/server/shared/marketplace/policies/catalog-download-access.policy';
import { SkillMarketplaceAccessContract } from '../contracts/skill-marketplace-access.contract';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class DownloadSkillUseCase {
  constructor(
    @InjectPinoLogger(DownloadSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly marketplace: SkillMarketplaceAccessContract,
  ) {}

  async execute(ref: string, userId: string | null = null, tenantId: string | null = null): Promise<SkillCatalogEntryEntity> {
    this.logger.info(`Downloading skill ref=${ref}`);

    const entry = await this.repository.findByRef(ref);

    if (entry?.files?.length) {
      return this.returnCachedEntry(entry, userId, tenantId);
    }

    if (entry) {
      const withArtifact = await this.hydrateFromArtifact(entry, userId, tenantId);
      if (withArtifact.files?.length) {
        return withArtifact;
      }
    }

    throw new NotFoundException(`Skill not found or has no downloadable files: ${ref}`);
  }

  private async returnCachedEntry(entry: SkillCatalogEntryEntity, userId: string | null, tenantId: string | null): Promise<SkillCatalogEntryEntity> {
    const marketplaceEntitlement = tenantId ? await this.marketplace.requireArtifactAccess(tenantId, { ref: entry.ref, version: entry.version }) : false;
    const hasEntitlement = marketplaceEntitlement || (await this.catalogPublishing.hasEntitlement(entry.ref, userId));
    assertCatalogDownloadAllowed({ publisherId: entry.publisherId, status: entry.status, price: entry.price, userId, hasEntitlement });
    const artifact = entry.artifactId
      ? await this.catalogPublishing.findArtifactById(entry.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(entry.ref, entry.version);
    await this.repository.incrementDownloadCount(entry.id);
    this.logger.info(`Returning cached skill id=${entry.id}`);
    return this.withArtifactPayload(entry, artifact?.payload);
  }

  private async hydrateFromArtifact(entry: SkillCatalogEntryEntity, userId: string | null, tenantId: string | null): Promise<SkillCatalogEntryEntity> {
    const marketplaceEntitlement = tenantId ? await this.marketplace.requireArtifactAccess(tenantId, { ref: entry.ref, version: entry.version }) : false;
    const hasEntitlement = marketplaceEntitlement || (await this.catalogPublishing.hasEntitlement(entry.ref, userId));
    assertCatalogDownloadAllowed({ publisherId: entry.publisherId, status: entry.status, price: entry.price, userId, hasEntitlement });
    const artifact = entry.artifactId
      ? await this.catalogPublishing.findArtifactById(entry.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(entry.ref, entry.version);
    await this.repository.incrementDownloadCount(entry.id);
    return this.withArtifactPayload(entry, artifact?.payload);
  }

  private withArtifactPayload(entry: SkillCatalogEntryEntity, payload: Record<string, unknown> | undefined): SkillCatalogEntryEntity {
    if (!payload) return entry;
    return {
      ...entry,
      files: (payload.files as SkillCatalogEntryEntity['files']) ?? entry.files,
      scripts: (payload.scripts as SkillCatalogEntryEntity['scripts']) ?? entry.scripts,
    };
  }
}
