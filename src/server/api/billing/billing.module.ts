import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module';
import { PaymentProviderContract } from './domain/contracts/payment-provider.contract';
import { TenantStatusContract } from './domain/contracts/tenant-status.contract';
import { BillingCustomerEntity } from './domain/entities/billing-customer.entity';
import { BillingEventEntity } from './domain/entities/billing-event.entity';
import { BillingPlanEntity } from './domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from './domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from './domain/entities/quota-reservation.entity';
import { UsageEventEntity } from './domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from './domain/entities/usage-meter-export.entity';
import { AppUsageRepository } from './domain/repositories/app-usage.repository';
import { BillingRepository } from './domain/repositories/billing.repository';
import { BillingReconciliationWorkerService } from './domain/services/billing-reconciliation-worker.service';
import { EntitlementPolicy } from './domain/services/entitlement.policy';
import { QuotaService } from './domain/services/quota.service';
import { QuotaStatusService } from './domain/services/quota-status.service';
import { StripeEventService } from './domain/services/stripe-event.service';
import { SubscriptionService } from './domain/services/subscription.service';
import { UsageLedgerService } from './domain/services/usage-ledger.service';
import { UsageMeterExportService } from './domain/services/usage-meter-export.service';
import { StripeWebhookController } from './inbound/controllers/stripe-webhook.controller';
import { BillingRouter } from './inbound/routers/billing.router';
import { StripeHttpAdapter } from './outbound/adapters/stripe-http.adapter';
import { TenantStatusAdapter } from './outbound/adapters/tenant-status.adapter';
import { TypeOrmAppUsageRepository } from './outbound/adapters/typeorm-app-usage.repository';
import { TypeOrmBillingRepository } from './outbound/adapters/typeorm-billing.repository';
@Module({
  imports: [
    TypeOrmModule.forFeature([
      BillingCustomerEntity,
      BillingEventEntity,
      BillingPlanEntity,
      BillingSubscriptionEntity,
      QuotaReservationEntity,
      UsageEventEntity,
      UsageMeterExportEntity,
    ]),
    TenancyModule,
  ],
  controllers: [StripeWebhookController],
  providers: [
    BillingRouter,
    { provide: AppUsageRepository, useClass: TypeOrmAppUsageRepository },
    BillingReconciliationWorkerService,
    EntitlementPolicy,
    QuotaService,
    StripeEventService,
    SubscriptionService,
    UsageLedgerService,
    UsageMeterExportService,
    QuotaStatusService,
    { provide: BillingRepository, useClass: TypeOrmBillingRepository },
    { provide: PaymentProviderContract, useClass: StripeHttpAdapter },
    { provide: TenantStatusContract, useClass: TenantStatusAdapter },
  ],
  exports: [AppUsageRepository, EntitlementPolicy, QuotaService, QuotaStatusService, UsageLedgerService, UsageMeterExportService, BillingRepository],
})
export class BillingModule {}
