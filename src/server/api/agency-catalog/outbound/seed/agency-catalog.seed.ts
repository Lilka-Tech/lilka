import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { MARKETPLACE_PUBLISHER_LILKA } from '@/server/shared/marketplace/marketplace-seed.constants';
import { AgencyCatalogRepository } from '../../domain/repositories/agency-catalog.repository';
import { MARKETPLACE_SEED_AGENCY_PACKAGES } from './data/marketplace-seed-packages';

@Injectable()
export class AgencyCatalogSeed implements OnModuleInit {
  constructor(
    @InjectPinoLogger(AgencyCatalogSeed.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.seed();
    } catch (err) {
      this.logger.warn(`Agency catalog seed failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async seed(): Promise<void> {
    for (const item of MARKETPLACE_SEED_AGENCY_PACKAGES) {
      try {
        const ref = `${item.type}:${MARKETPLACE_PUBLISHER_LILKA}/${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const existing = await this.repository.findByRef(ref);
        if (existing?.status === 'published') continue;

        const artifact = await this.catalogPublishing.saveArtifact({
          ref,
          kind: item.type,
          version: item.packageJson.semver as string,
          publisherId: MARKETPLACE_PUBLISHER_LILKA,
          payload: item.packageJson,
        });

        await this.repository.save({
          ref,
          name: item.name,
          description: item.description,
          type: item.type,
          packageJson: item.packageJson,
          artifactId: artifact.id,
          version: item.packageJson.semver as string,
          publisherId: MARKETPLACE_PUBLISHER_LILKA,
          price: 0,
          currency: 'USD',
          tags: item.tags,
          status: 'published',
          publishedAt: new Date(),
        });
        await this.catalogPublishing.grantEntitlement(ref, MARKETPLACE_PUBLISHER_LILKA, 'owner');
        this.logger.info(`Seeded ${item.type}: ${item.name}`);
      } catch (err) {
        this.logger.warn(`Skipped ${item.type} seed "${item.name}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger.info('Agency catalog seed complete');
  }
}
