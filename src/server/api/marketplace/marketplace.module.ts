import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { RestTenantContextService } from '../cloud/inbound/rest-tenant-context.service';
import { TenancyModule } from '../tenancy/tenancy.module';
import { TenantApiKeyEntity } from './domain/entities/api-key.entity';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceFeePolicyEntity,
  MarketplaceLedgerEntryEntity,
  MarketplaceListingVersionEntity,
  MarketplaceModerationCaseEntity,
  MarketplaceOrderEntity,
  MarketplacePaymentEntity,
  MarketplacePackageSubmissionEntity,
  MarketplacePayoutEntity,
  MarketplacePurchaseEntitlementEntity,
  MarketplaceSellerAccountEntity,
} from './domain/entities/marketplace.entities';
import { MarketplacePackageStorageContract } from './domain/contracts/marketplace-package-storage.contract';
import { MarketplacePackageDeliveryService } from './domain/services/marketplace-package-delivery.service';
import { S3MarketplacePackageStorageAdapter } from './outbound/s3-marketplace-package-storage.adapter';
import { ApiKeyService } from './domain/services/api-key.service';
import { MarketplaceService } from './domain/services/marketplace.service';
import { MarketplaceEconomicsService } from './domain/services/marketplace-economics.service';
import { MarketplaceController } from './inbound/marketplace.controller';
import { PublicBillingController } from './inbound/public-billing.controller';
import { PublicUsageController } from './inbound/public-usage.controller';
export const MARKETPLACE_ENTITIES = [
  TenantApiKeyEntity,
  MarketplaceListingVersionEntity,
  MarketplaceSellerAccountEntity,
  MarketplaceFeePolicyEntity,
  MarketplaceOrderEntity,
  MarketplacePaymentEntity,
  MarketplaceLedgerEntryEntity,
  MarketplacePurchaseEntitlementEntity,
  MarketplacePayoutEntity,
  MarketplaceModerationCaseEntity,
  MarketplacePackageSubmissionEntity,
  MarketplaceDownloadTicketEntity,
];
@Module({
  imports: [TypeOrmModule.forFeature(MARKETPLACE_ENTITIES), AuthModule, TenancyModule, BillingModule],
  controllers: [MarketplaceController, PublicUsageController, PublicBillingController],
  providers: [ApiKeyService, MarketplaceEconomicsService, MarketplaceService, MarketplacePackageDeliveryService, RestTenantContextService, { provide: MarketplacePackageStorageContract, useClass: S3MarketplacePackageStorageAdapter }],
  exports: [ApiKeyService, MarketplaceEconomicsService, MarketplaceService, MarketplacePackageDeliveryService],
})
export class MarketplaceModule {}
