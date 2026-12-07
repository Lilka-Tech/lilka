import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '@/server/api/auth/auth.module';
import { BillingModule } from '@/server/api/billing/billing.module';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
import { MarketplacePackageStorageContract } from './domain/contracts/marketplace-package-storage.contract';
import { TenantApiKeyEntity } from './domain/entities/api-key.entity';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceFeePolicyEntity,
  MarketplaceLedgerEntryEntity,
  MarketplaceListingVersionEntity,
  MarketplaceModerationCaseEntity,
  MarketplaceOrderEntity,
  MarketplacePackageSubmissionEntity,
  MarketplacePaymentEntity,
  MarketplacePayoutEntity,
  MarketplacePurchaseEntitlementEntity,
  MarketplaceSellerAccountEntity,
} from './domain/entities/marketplace.entities';
import { ApiKeyService } from './domain/services/api-key.service';
import { MarketplaceService } from './domain/services/marketplace.service';
import { MarketplaceEconomicsService } from './domain/services/marketplace-economics.service';
import { MarketplaceGitPublicationService } from './domain/services/marketplace-git-publication.service';
import { MarketplacePackageDeliveryService } from './domain/services/marketplace-package-delivery.service';
import { MarketplacePaymentProviderService } from './domain/services/marketplace-payment-provider.service';
import { MarketplacePluginValidatorService } from './domain/services/marketplace-plugin-validator.service';
import { MarketplaceToolValidatorService } from './domain/services/marketplace-tool-validator.service';
import { MarketplaceController } from './inbound/marketplace.controller';
import { MarketplacePaymentWebhookController } from './inbound/marketplace-payment-webhook.controller';
import { PublicBillingController } from './inbound/public-billing.controller';
import { PublicUsageController } from './inbound/public-usage.controller';
import { S3MarketplacePackageStorageAdapter } from './outbound/s3-marketplace-package-storage.adapter';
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
  controllers: [MarketplaceController, MarketplacePaymentWebhookController, PublicUsageController, PublicBillingController],
  providers: [
    ApiKeyService,
    MarketplaceEconomicsService,
    MarketplaceService,
    MarketplacePackageDeliveryService,
    MarketplacePaymentProviderService,
    MarketplacePluginValidatorService,
    MarketplaceToolValidatorService,
    MarketplaceGitPublicationService,
    RestTenantContextService,
    {
      provide: MarketplacePackageStorageContract,
      useClass: S3MarketplacePackageStorageAdapter,
    },
  ],
  exports: [ApiKeyService, MarketplaceEconomicsService, MarketplaceService, MarketplacePackageDeliveryService],
})
export class MarketplaceModule {}
