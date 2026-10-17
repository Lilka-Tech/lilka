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

// Tier model: Plus grants cloud execution only; Pro is a superset that also manages secrets and
// sharing (project_secrets + cloud_sharing). Free grants nothing.

async function newRepository() {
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
  const repository = new TypeOrmBillingRepository(dataSource.getRepository(BillingCustomerEntity), dataSource.getRepository(BillingPlanEntity), dataSource);
  return { dataSource, repository };
}

describe('Billing plan tiers (Plus / Pro)', () => {
  it('seeds a Plus plan that grants cloud execution but NOT secrets or sharing', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-none'); // triggers ensurePlans()
      const plus = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'plus' });

      expect(plus.capabilities).toEqual(['cloud_runs']);
      expect(plus.capabilities).not.toContain('webhooks');
      expect(plus.capabilities).not.toContain('project_secrets');
      expect(plus.capabilities).not.toContain('cloud_sharing');
    } finally {
      await dataSource.destroy();
    }
  });

  it('seeds a Pro plan that is a superset: cloud_runs + project_secrets + cloud_sharing', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-none');
      const pro = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'pro' });

      expect(pro.capabilities).toContain('cloud_runs');
      expect(pro.capabilities).toContain('webhooks');
      expect(pro.capabilities).toContain('project_secrets');
      expect(pro.capabilities).toContain('cloud_sharing');
    } finally {
      await dataSource.destroy();
    }
  });

  it('resolves a Plus subscriber to the Plus plan without secret capabilities', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.upsertProviderSubscription({
        tenantId: 'tenant-plus',
        providerSubscriptionId: 'sub_plus',
        planCode: 'plus',
        status: 'active',
        providerCreatedAt: new Date(),
      });

      const plan = await repository.currentPlan('tenant-plus');

      expect(plan.code).toBe('plus');
      expect(plan.capabilities).toContain('cloud_runs');
      expect(plan.capabilities).not.toContain('project_secrets');
    } finally {
      await dataSource.destroy();
    }
  });
});

it('projects legacy persisted Plus and Pro capabilities onto the contract without rewriting limits or deleting rows', async () => {
  const { dataSource, repository } = await newRepository();
  try {
    for (const code of ['plus', 'pro']) {
      await repository.upsertProviderSubscription({
        tenantId: `legacy-${code}`,
        providerSubscriptionId: `sub-legacy-${code}`,
        planCode: code,
        status: 'active',
        providerCreatedAt: new Date(),
      });
      const rows = dataSource.getRepository(BillingPlanEntity);
      const before = await rows.findOneByOrFail({ code });
      const legacy = code === 'plus' ? ['cloud_runs', 'webhooks', 'project_secrets'] : ['cloud_runs'];
      await rows.update(before.id, { capabilities: legacy });
      const projected = await repository.currentPlan(`legacy-${code}`);
      expect(projected.id).toBe(before.id);
      expect(projected.limits).toEqual(before.limits);
      expect(projected.capabilities).toEqual(code === 'plus' ? ['cloud_runs'] : ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing']);
      expect((await rows.findOneByOrFail({ id: before.id })).capabilities).toEqual(legacy);
    }
  } finally {
    await dataSource.destroy();
  }
});
