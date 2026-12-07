import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import { BillingEventEntity } from '@/server/api/billing/domain/entities/billing-event.entity';
import { BillingPlanEntity } from '@/server/api/billing/domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from '@/server/api/billing/domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from '@/server/api/billing/domain/entities/quota-reservation.entity';
import { UsageEventEntity } from '@/server/api/billing/domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from '@/server/api/billing/domain/entities/usage-meter-export.entity';
import { TypeOrmBillingRepository } from '@/server/api/billing/outbound/adapters/typeorm-billing.repository';

// Spec anchor: SEC-10 — Pro plan must actually grant the project_secrets capability so that
// EntitlementPolicy.require(tenant, 'project_secrets') passes for a Pro tenant.

async function newDataSource() {
  const dataSource = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      BillingCustomerEntity,
      BillingPlanEntity,
      BillingSubscriptionEntity,
      BillingEventEntity,
      UsageEventEntity,
      QuotaReservationEntity,
      UsageMeterExportEntity,
    ],
  });
  await dataSource.initialize();
  return dataSource;
}

describe('Pro plan capabilities seed', () => {
  it('seeds the Pro plan with the project_secrets capability', async () => {
    const dataSource = await newDataSource();
    try {
      const customers = dataSource.getRepository(BillingCustomerEntity);
      const repository = new TypeOrmBillingRepository(customers, dataSource.getRepository(BillingPlanEntity), dataSource);

      // currentPlan() triggers ensurePlans(), which seeds both Free and Pro.
      await repository.currentPlan('tenant-without-subscription');
      const proPlan = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'enterprise' });

      expect(proPlan.capabilities).toContain('project_secrets');
    } finally {
      await dataSource.destroy();
    }
  });

  it('resolves a Pro subscriber to a plan carrying project_secrets', async () => {
    const dataSource = await newDataSource();
    try {
      const customers = dataSource.getRepository(BillingCustomerEntity);
      const repository = new TypeOrmBillingRepository(customers, dataSource.getRepository(BillingPlanEntity), dataSource);

      await repository.upsertProviderSubscription({
        tenantId: 'tenant-pro',
        providerSubscriptionId: 'sub_pro',
        planCode: 'enterprise',
        status: 'active',
        providerCreatedAt: new Date(),
      });

      const plan = await repository.currentPlan('tenant-pro');

      expect(plan.code).toBe('enterprise');
      expect(plan.capabilities).toContain('project_secrets');
    } finally {
      await dataSource.destroy();
    }
  });
});
