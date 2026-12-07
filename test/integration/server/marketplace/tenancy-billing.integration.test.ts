import { afterEach, describe, expect, test } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BillingModule } from '@/server/api/billing/billing.module';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { ProjectRepository } from '@/server/api/projects/domain/repositories/project.repository';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { TenantRepository } from '@/server/api/tenancy/domain/repositories/tenant.repository';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { createTestApp } from './setup';

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function fixture() {
  const testApp = await createTestApp([TenancyModule, ProjectsModule, BillingModule]);
  app = testApp.app;
  const dataSource = testApp.moduleRef.get(DataSource);
  const users = dataSource.getRepository(UserEntity);
  const userA = await users.save(users.create({ externalIdentity: 'auth|a', displayName: 'A', email: 'a@example.com', avatarUrl: null, bio: null }));
  const userB = await users.save(users.create({ externalIdentity: 'auth|b', displayName: 'B', email: 'b@example.com', avatarUrl: null, bio: null }));
  const tenants = testApp.moduleRef.get(TenantRepository);
  const tenantA = await tenants.ensurePersonal(userA.id, userA.displayName);
  const tenantB = await tenants.ensurePersonal(userB.id, userB.displayName);
  return { ...testApp, dataSource, tenants, tenantA, tenantB, userA, userB };
}

describe('tenancy and billing persistence', () => {
  test('personal provisioning is idempotent and project repository cannot cross tenant', async () => {
    const { moduleRef, tenants, tenantA, tenantB, userA } = await fixture();
    expect((await tenants.ensurePersonal(userA.id, 'Changed name')).id).toBe(tenantA.id);
    const projects = moduleRef.get(ProjectRepository);
    const project = await projects.createWithOwnerMember(
      { tenantId: tenantA.id, name: 'Private A', visibility: 'private', ownerId: userA.id, snapshot: {}, version: 1 },
      userA.id,
    );
    expect((await projects.findById(project.id, tenantA.id))?.id).toBe(project.id);
    expect(await projects.findById(project.id, tenantB.id)).toBeNull();
    expect(await projects.findByMemberId(userA.id, tenantB.id)).toEqual([]);
  });

  test('Free and Pro capabilities derive from reconciled subscription state', async () => {
    const { moduleRef, tenantA } = await fixture();
    const billing = moduleRef.get(BillingRepository);
    const policy = moduleRef.get(EntitlementPolicy);
    expect((await policy.effective(tenantA.id)).capabilities).toEqual([]);
    await billing.upsertProviderSubscription({
      tenantId: tenantA.id,
      providerSubscriptionId: 'sub_a',
      planCode: 'team',
      status: 'active',
      providerCreatedAt: new Date('2026-08-27T00:00:00Z'),
    });
    expect((await policy.effective(tenantA.id)).capabilities).toEqual(['cloud_runs', 'app:coding-agents', 'webhooks', 'project_secrets', 'cloud_sharing']);
    await billing.upsertProviderSubscription({
      tenantId: tenantA.id,
      providerSubscriptionId: 'sub_a',
      planCode: 'team',
      status: 'canceled',
      providerCreatedAt: new Date('2026-08-28T00:00:00Z'),
    });
    expect((await policy.effective(tenantA.id)).capabilities).toEqual([]);
    await billing.upsertProviderSubscription({
      tenantId: tenantA.id,
      providerSubscriptionId: 'sub_a',
      planCode: 'team',
      status: 'active',
      providerCreatedAt: new Date('2026-08-26T00:00:00Z'),
    });
    expect((await policy.effective(tenantA.id)).capabilities).toEqual([]);
  });

  test('usage idempotency, tenant aggregation and reservation limits are enforced', async () => {
    const { moduleRef, tenantA, tenantB } = await fixture();
    const billing = moduleRef.get(BillingRepository);
    const occurredAt = new Date('2026-08-27T12:00:00Z');
    expect(await billing.recordUsage({ idempotencyKey: 'a:compute', tenantId: tenantA.id, metric: 'compute_ms', quantity: 10, occurredAt })).toBe('created');
    expect(await billing.recordUsage({ idempotencyKey: 'a:compute', tenantId: tenantA.id, metric: 'compute_ms', quantity: 10, occurredAt })).toBe('duplicate');
    await billing.recordUsage({ idempotencyKey: 'b:compute', tenantId: tenantB.id, metric: 'compute_ms', quantity: 99, occurredAt });
    expect(await billing.aggregateUsage(tenantA.id, new Date('2026-08-01'), new Date('2026-09-01'))).toMatchObject({ compute_ms: 10 });
    await billing.reserveRun(tenantA.id, 'run:a', 1, 60_000);
    await expect(billing.reserveRun(tenantA.id, 'run:b', 1, 60_000)).rejects.toThrow('Concurrent cloud run quota exceeded');
    await billing.releaseRun('run:a');
    expect((await billing.reserveRun(tenantA.id, 'run:b', 1, 60_000)).id).toBeString();
  });

  test('usage meter export checkpoint removes an event from the pending cursor', async () => {
    const { moduleRef, tenantA } = await fixture();
    const billing = moduleRef.get(BillingRepository);
    await billing.recordUsage({ idempotencyKey: 'meter:run', tenantId: tenantA.id, metric: 'run', quantity: 1, occurredAt: new Date() });
    const [pending] = await billing.listUnexportedUsage(10);
    expect(pending.tenantId).toBe(tenantA.id);
    await billing.markUsageExported(pending.id, `lilka_usage_${pending.id}`);
    expect(await billing.listUnexportedUsage(10)).toEqual([]);
    await billing.markUsageExported(pending.id, `lilka_usage_${pending.id}`);
    expect(await billing.listUnexportedUsage(10)).toEqual([]);
  });
});
