import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsageExternalCollectorPort } from './domain/contracts/usage-external-collector.port';
import { UsagePricingCatalogPort } from './domain/contracts/usage-pricing-catalog.port';
import { UsageQuotaProbePort } from './domain/contracts/usage-quota-probe.port';
import { UsageCollectorSettingsEntity } from './domain/entities/usage-collector-settings.entity';
import { UsageExternalEventEntity } from './domain/entities/usage-external-event.entity';
import { UsageModelAliasEntity } from './domain/entities/usage-model-alias.entity';
import { UsageOpenRouterModelEntity } from './domain/entities/usage-openrouter-model.entity';
import { UsageQuotaSnapshotEntity } from './domain/entities/usage-quota-snapshot.entity';
import { UsageSourceWatermarkEntity } from './domain/entities/usage-source-watermark.entity';
import { UsageSubscriptionEntity } from './domain/entities/usage-subscription.entity';
import { UsageSyncRunEntity } from './domain/entities/usage-sync-run.entity';
import { UsageStoreRepository } from './domain/repositories/usage-store.repository';
import { UsagePricingEngineService } from './domain/services/usage-pricing-engine.service';
import { UsageProjectMatcherService } from './domain/services/usage-project-matcher.service';
import { UsageSavingsCalculatorService } from './domain/services/usage-savings-calculator.service';
import { ManageUsageAliasesUseCase } from './domain/use-cases/manage-usage-aliases.use-case';
import { ManageUsageCollectorSettingsUseCase } from './domain/use-cases/manage-usage-collector-settings.use-case';
import { ManageUsageSubscriptionsUseCase } from './domain/use-cases/manage-usage-subscriptions.use-case';
import { QueryUsageDashboardUseCase } from './domain/use-cases/query-usage-dashboard.use-case';
import { QueryUsageQuotasUseCase } from './domain/use-cases/query-usage-quotas.use-case';
import { SyncUsageSourcesUseCase } from './domain/use-cases/sync-usage-sources.use-case';
import { UsageRouter } from './inbound/routers/usage.router';
import { ExternalCollectorRegistryAdapter } from './outbound/adapters/external-collectors/external-collector-registry.adapter';
import { OpenRouterPricingCatalogAdapter } from './outbound/adapters/openrouter-pricing-catalog.adapter';
import { QuotaProbeRegistryAdapter } from './outbound/adapters/quota-probes/quota-probe-registry.adapter';
import { TypeOrmUsageStoreRepository } from './outbound/repositories/typeorm-usage-store.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UsageSubscriptionEntity,
      UsageExternalEventEntity,
      UsageOpenRouterModelEntity,
      UsageModelAliasEntity,
      UsageQuotaSnapshotEntity,
      UsageSourceWatermarkEntity,
      UsageSyncRunEntity,
      UsageCollectorSettingsEntity,
    ]),
  ],
  providers: [
    UsageRouter,
    UsagePricingEngineService,
    UsageSavingsCalculatorService,
    UsageProjectMatcherService,
    ManageUsageCollectorSettingsUseCase,
    ManageUsageSubscriptionsUseCase,
    ManageUsageAliasesUseCase,
    SyncUsageSourcesUseCase,
    QueryUsageQuotasUseCase,
    QueryUsageDashboardUseCase,
    { provide: UsageStoreRepository, useClass: TypeOrmUsageStoreRepository },
    { provide: UsagePricingCatalogPort, useClass: OpenRouterPricingCatalogAdapter },
    { provide: UsageExternalCollectorPort, useClass: ExternalCollectorRegistryAdapter },
    { provide: UsageQuotaProbePort, useClass: QuotaProbeRegistryAdapter },
  ],
  exports: [],
})
export class UsageModule {}
