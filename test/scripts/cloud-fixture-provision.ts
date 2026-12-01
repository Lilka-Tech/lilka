/** Isolated QA identity/billing fixtures only; no provider calls or existing-row updates. */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import { BillingPlanEntity } from '@/server/api/billing/domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from '@/server/api/billing/domain/entities/billing-subscription.entity';
import { TypeOrmBillingRepository } from '@/server/api/billing/outbound/adapters/typeorm-billing.repository';
import { ProjectEntity } from '@/server/api/projects/domain/entities/project.entity';
import { ProjectMemberEntity } from '@/server/api/projects/domain/entities/project-member.entity';
import { TenantEntity } from '@/server/api/tenancy/domain/entities/tenant.entity';
import { TenantMemberEntity } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';

const output = process.env.CLOUD_FIXTURE_OUTPUT;
if (!output || !process.env.DATABASE_URL) throw new Error('Fixture output and database required');
const filename = `${output}/provision.json`;
if (await Bun.file(filename).exists()) {
  console.log(JSON.stringify({ fixtureProvisioned: true, reused: true }));
  process.exit(0);
}
const ids = {
  tenantId: randomUUID(),
  userId: randomUUID(),
  projectId: randomUUID(),
  planId: randomUUID(),
};
const externalIdentity = `qa-cloud-${randomUUID()}`;
const db = await new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
  entities: [
    UserEntity,
    TenantEntity,
    TenantMemberEntity,
    ProjectEntity,
    ProjectMemberEntity,
    BillingPlanEntity,
    BillingCustomerEntity,
    BillingSubscriptionEntity,
  ],
  synchronize: false,
}).initialize();
try {
  await new TypeOrmBillingRepository(db.getRepository(BillingCustomerEntity), db.getRepository(BillingPlanEntity), db).currentPlan(ids.tenantId);
  await db.transaction(async (manager) => {
    await manager.insert(UserEntity, {
      id: ids.userId,
      externalIdentity,
      displayName: 'Isolated cloud validation',
      email: `${externalIdentity}@example.invalid`,
    });
    await manager.insert(TenantEntity, {
      id: ids.tenantId,
      slug: externalIdentity,
      name: 'QA cloud validation',
      type: 'organization',
      status: 'active',
    });
    await manager.insert(TenantMemberEntity, {
      tenantId: ids.tenantId,
      userId: ids.userId,
      role: 'owner',
    });
    await manager.insert(ProjectEntity, {
      id: ids.projectId,
      tenantId: ids.tenantId,
      ownerId: ids.userId,
      name: 'QA isolated cloud fixture',
      snapshot: {},
      visibility: 'private',
    });
    await manager.insert(ProjectMemberEntity, {
      projectId: ids.projectId,
      userId: ids.userId,
      role: 'manager',
    });
    const activePlan = await manager.findOne(BillingPlanEntity, {
      where: { code: 'pro', active: true },
      order: { version: 'DESC' },
    });
    if (!activePlan) throw new Error('Existing active Pro plan required; fixture will not change plan catalog');
    ids.planId = activePlan.id;
    await manager.insert(BillingCustomerEntity, { tenantId: ids.tenantId });
    await manager.insert(BillingSubscriptionEntity, {
      tenantId: ids.tenantId,
      planId: ids.planId,
      status: 'active',
      effectiveAt: new Date(),
      currentPeriodEnd: new Date(Date.now() + 3600000),
    });
  });
  await Bun.write(filename, JSON.stringify({ fixture: true, ...ids, externalIdentity }, null, 2));
  console.log(JSON.stringify({ fixtureProvisioned: true, ...ids }));
} finally {
  await db.destroy();
}
