import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { assertCatalogDownloadAllowed } from '@/server/shared/marketplace/policies/catalog-download-access.policy';
import { AgencyMarketplaceAccessContract } from '../contracts/agency-marketplace-access.contract';
import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class DownloadAgencyUseCase {
  constructor(
    @InjectPinoLogger(DownloadAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly marketplace: AgencyMarketplaceAccessContract,
  ) {}

  async execute(id: string, userId: string | null, tenantId: string | null = null): Promise<AgencyCatalogEntryEntity> {
    this.logger.info(`Downloading agency id=${id}`);
    const entry = await this.repository.findById(id);
    if (!entry) throw new NotFoundException('Entry not found');
    const marketplaceEntitlement = tenantId ? await this.marketplace.requireArtifactAccess(tenantId, { ref: entry.ref, version: entry.version }) : false;
    const hasEntitlement = marketplaceEntitlement || (await this.catalogPublishing.hasEntitlement(entry.ref, userId));
    assertCatalogDownloadAllowed({ publisherId: entry.publisherId, status: entry.status, price: entry.price, userId, hasEntitlement });
    const artifact = entry.artifactId
      ? await this.catalogPublishing.findArtifactById(entry.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(entry.ref, entry.version);
    await this.repository.incrementDownloadCount(id);
    this.logger.info(`Downloaded id=${id}`);
    return { ...entry, packageJson: artifact?.payload ?? entry.packageJson };
  }
}
