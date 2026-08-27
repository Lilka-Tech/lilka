import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantApiKeyEntity } from './domain/entities/api-key.entity';
import { MarketplaceFeePolicyEntity, MarketplaceLedgerEntryEntity, MarketplaceListingVersionEntity, MarketplaceModerationCaseEntity, MarketplaceOrderEntity, MarketplacePaymentEntity, MarketplacePayoutEntity, MarketplacePurchaseEntitlementEntity, MarketplaceSellerAccountEntity } from './domain/entities/marketplace.entities';
import { ApiKeyService } from './domain/services/api-key.service';
import { MarketplaceEconomicsService } from './domain/services/marketplace-economics.service';
import { MarketplaceService } from './domain/services/marketplace.service';
import { MarketplaceController } from './inbound/marketplace.controller';
import { AuthModule } from '../auth/auth.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { RestTenantContextService } from '../cloud/inbound/rest-tenant-context.service';
import { BillingModule } from '../billing/billing.module';
import { PublicUsageController } from './inbound/public-usage.controller';
import { PublicBillingController } from './inbound/public-billing.controller';
export const MARKETPLACE_ENTITIES = [TenantApiKeyEntity, MarketplaceListingVersionEntity, MarketplaceSellerAccountEntity, MarketplaceFeePolicyEntity, MarketplaceOrderEntity, MarketplacePaymentEntity, MarketplaceLedgerEntryEntity, MarketplacePurchaseEntitlementEntity, MarketplacePayoutEntity, MarketplaceModerationCaseEntity];
@Module({ imports: [TypeOrmModule.forFeature(MARKETPLACE_ENTITIES), AuthModule, TenancyModule, BillingModule], controllers: [MarketplaceController, PublicUsageController, PublicBillingController], providers: [ApiKeyService, MarketplaceEconomicsService, MarketplaceService, RestTenantContextService], exports: [ApiKeyService, MarketplaceEconomicsService, MarketplaceService] })
export class MarketplaceModule {}
