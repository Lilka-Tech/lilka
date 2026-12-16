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

describe('Billing plan tiers (Personal / Organization / Enterprise)', () => {
  it('seeds Personal with no paid capabilities', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-none');
      const free = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'free' });
      expect(free.capabilities).toEqual([]);
    } finally {
      await dataSource.destroy();
    }
  });

  it('seeds Organization with cloud runs, coding-agents app, secrets and sharing', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-none');
      const team = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'team' });
      expect(team.capabilities).toContain('cloud_runs');
      expect(team.capabilities).toContain('app:coding-agents');
      expect(team.capabilities).toContain('project_secrets');
      expect(team.capabilities).toContain('cloud_sharing');
    } finally {
      await dataSource.destroy();
    }
  });

  it('seeds Enterprise as the superset with SSO, audit and dedicated runner', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-none');
      const enterprise = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'enterprise' });
      for (const capability of ['cloud_runs', 'app:coding-agents', 'project_secrets', 'cloud_sharing', 'sso', 'audit', 'dedicated_runner']) {
        expect(enterprise.capabilities).toContain(capability);
      }
    } finally {
      await dataSource.destroy();
    }
  });

  it('persists subscription quantity and resolves the organization plan', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.upsertProviderSubscription({
        tenantId: 'tenant-team',
        providerSubscriptionId: 'sub_team',
        planCode: 'team',
        status: 'active',
        providerCreatedAt: new Date(),
        quantity: 7,
      });
      const plan = await repository.currentPlan('tenant-team');
      expect(plan.code).toBe('team');
      expect(plan.capabilities).toContain('app:coding-agents');
      const subscription = await dataSource.getRepository(BillingSubscriptionEntity).findOneByOrFail({ tenantId: 'tenant-team' });
      expect(subscription.quantity).toBe(7);
    } finally {
      await dataSource.destroy();
    }
  });

  it('projects legacy plus/pro rows onto the current contract without deleting them', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      for (const code of ['plus', 'pro']) {
        const plans = dataSource.getRepository(BillingPlanEntity);
        const plan = await plans.save({
          code,
          version: 1,
          name: code,
          capabilities: JSON.stringify(['cloud_runs']),
          limits: JSON.stringify({ webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 }),
          active: true,
        });
        await repository.upsertProviderSubscription({
          tenantId: `legacy-${code}`,
          providerSubscriptionId: `sub-legacy-${code}`,
          planCode: code,
          status: 'active',
          providerCreatedAt: new Date(),
        });
        const before = plan;
        const projected = await repository.currentPlan(`legacy-${code}`);
        expect(projected.id).toBe(before.id);
        expect(projected.capabilities).toContain('cloud_runs');
      }
    } finally {
      await dataSource.destroy();
    }
  });
});

// Spec anchor: SEC-10 — Pro plan must actually grant the project_secrets capability so that
// EntitlementPolicy.require(tenant, 'project_secrets') passes for a Pro tenant.
describe('Pro plan capabilities seed', () => {
  it('seeds the Pro plan with the project_secrets capability', async () => {
    const { dataSource, repository } = await newRepository();
    try {
      await repository.currentPlan('tenant-without-subscription');
      const proPlan = await dataSource.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'enterprise' });

      expect(proPlan.capabilities).toContain('project_secrets');
    } finally {
      await dataSource.destroy();
    }
  });

  it('resolves a Pro subscriber to a plan carrying project_secrets', async () => {
    const { dataSource, repository } = await newRepository();
    try {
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
