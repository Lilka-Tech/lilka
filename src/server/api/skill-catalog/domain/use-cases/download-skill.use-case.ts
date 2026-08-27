import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { assertCatalogDownloadAllowed } from '@/server/shared/marketplace/policies/catalog-download-access.policy';
import type { SkillSourceContract } from '../contracts/skill-source.contract';
import { SKILL_SOURCES } from '../contracts/skill-sources.token';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';
import { MarketplaceService } from '../../../marketplace/domain/services/marketplace.service';

@Injectable()
export class DownloadSkillUseCase {
  constructor(
    @InjectPinoLogger(DownloadSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    @Inject(SKILL_SOURCES)
    private readonly sources: SkillSourceContract[],
    private readonly marketplace: MarketplaceService,
  ) {}

  async execute(ref: string, userId: string | null = null, tenantId: string | null = null): Promise<SkillCatalogEntryEntity> {
    this.logger.info(`Downloading skill ref=${ref}`);

    const entry = await this.repository.findByRef(ref);

    if (entry?.files?.length) {
      return this.returnCachedEntry(entry, userId, tenantId);
    }

    const hydrated = await this.fetchAndPersistSkillContent(ref, entry);
    if (hydrated?.files?.length) {
      return hydrated;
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
    const hasEntitlement = marketplaceEntitlement || await this.catalogPublishing.hasEntitlement(entry.ref, userId);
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
    const hasEntitlement = marketplaceEntitlement || await this.catalogPublishing.hasEntitlement(entry.ref, userId);
    assertCatalogDownloadAllowed({ publisherId: entry.publisherId, status: entry.status, price: entry.price, userId, hasEntitlement });
    const artifact = entry.artifactId
      ? await this.catalogPublishing.findArtifactById(entry.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(entry.ref, entry.version);
    await this.repository.incrementDownloadCount(entry.id);
    return this.withArtifactPayload(entry, artifact?.payload);
  }

  private async fetchAndPersistSkillContent(ref: string, existing: SkillCatalogEntryEntity | null): Promise<SkillCatalogEntryEntity | null> {
    const sourceName = ref.split(':')[0];
    const source = this.sources.find((s) => s.source === sourceName);
    if (!source) return null;

    const content = await source.fetchContent(ref);
    if (!content?.files?.length) {
      this.logger.warn(`Skill source "${sourceName}" returned no files for ref=${ref}`);
      return null;
    }

    const entry = await this.repository.upsertByRef({
      ref,
      name: content.name,
      description: content.description,
      source: sourceName,
      files: content.files,
      scripts: content.scripts ?? null,
      publisherId: existing?.publisherId ?? sourceName,
      status: existing?.status ?? 'published',
      publishedAt: existing?.publishedAt ?? new Date(),
      lastIndexedAt: new Date(),
    });
    await this.repository.incrementDownloadCount(entry.id);
    this.logger.info(`Fetched and cached skill id=${entry.id}`);
    return entry;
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
