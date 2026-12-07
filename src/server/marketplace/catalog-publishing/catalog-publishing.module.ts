import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { CatalogEntitlementEntity } from './domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from './domain/entities/published-catalog-artifact.entity';
import { CatalogPublishingRepository } from './domain/repositories/catalog-publishing.repository';
import { ExternalCatalogHttpAdapter } from './outbound/adapters/external-catalog-http.adapter';
import { TypeOrmCatalogPublishingRepository } from './outbound/adapters/typeorm-catalog-publishing.repository';

@Module({
  imports: [GlobalModule, TypeOrmModule.forFeature([PublishedCatalogArtifactEntity, CatalogEntitlementEntity])],
  providers: [
    ExternalCatalogHttpAdapter,
    { provide: CatalogPublishingRepository, useClass: TypeOrmCatalogPublishingRepository },
    { provide: CatalogArtifactStore, useExisting: CatalogPublishingRepository },
  ],
  exports: [CatalogPublishingRepository, CatalogArtifactStore, ExternalCatalogHttpAdapter],
})
export class CatalogPublishingModule {}
