import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import { BillingEventEntity } from '@/server/api/billing/domain/entities/billing-event.entity';
import { BillingPlanEntity } from '@/server/api/billing/domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from '@/server/api/billing/domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from '@/server/api/billing/domain/entities/quota-reservation.entity';
import { UsageEventEntity } from '@/server/api/billing/domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from '@/server/api/billing/domain/entities/usage-meter-export.entity';
import { TypeOrmBillingRepository } from '@/server/api/billing/outbound/adapters/typeorm-billing.repository';
import { InitialApiSchema1730000000000 } from '@/server/api/database/migrations/1730000000000-InitialApiSchema';
import { CloudAutomationSchema1730000001000 } from '@/server/api/database/migrations/1730000001000-CloudAutomationSchema';
import { CloudExecutionSchema1730000001100 } from '@/server/api/database/migrations/1730000001100-CloudExecutionSchema';
import { CloudTenancyBilling1730000001200 } from '@/server/api/database/migrations/1730000001200-CloudTenancyBilling';
import { PaidMarketplaceSchema1730000001300 } from '@/server/api/database/migrations/1730000001300-PaidMarketplaceSchema';
import { CloudIntegrityAndCallbacks1730000001400 } from '@/server/api/database/migrations/1730000001400-CloudIntegrityAndCallbacks';
import { BillingUsageMeterExport1730000001500 } from '@/server/api/database/migrations/1730000001500-BillingUsageMeterExport';
import { API_MIGRATIONS } from '@/server/api/database/migrations.registry';
import { MarketplaceModule } from '@/server/api/marketplace/marketplace.module';
import { TenantEntity } from '@/server/api/tenancy/domain/entities/tenant.entity';
import { TenantAuditEventEntity } from '@/server/api/tenancy/domain/entities/tenant-audit-event.entity';
import { TenantInviteEntity } from '@/server/api/tenancy/domain/entities/tenant-invite.entity';
import { TenantMemberEntity } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import { TypeOrmTenantRepository } from '@/server/api/tenancy/outbound/adapters/typeorm-tenant.repository';

const adminUrl = process.env.DATABASE_URL;
const suite = adminUrl ? describe : describe.skip;
const migrationsBeforeMeter = [
  InitialApiSchema1730000000000,
  CloudAutomationSchema1730000001000,
  CloudExecutionSchema1730000001100,
  CloudTenancyBilling1730000001200,
  PaidMarketplaceSchema1730000001300,
  CloudIntegrityAndCallbacks1730000001400,
];
const entities = [
  BillingCustomerEntity,
  BillingEventEntity,
  BillingPlanEntity,
  BillingSubscriptionEntity,
  QuotaReservationEntity,
  UsageEventEntity,
  UsageMeterExportEntity,
  TenantEntity,
  TenantMemberEntity,
  TenantInviteEntity,
  TenantAuditEventEntity,
];

suite('PostgreSQL tenancy and billing contracts', () => {
  const databaseName = `lilka_e01e02_${randomUUID().replaceAll('-', '')}`;
  let admin: DataSource;
  let db: DataSource;
  let testDatabaseUrl: string;

  beforeAll(async () => {
    const url = new URL(adminUrl!);
    const adminDatabase = url.pathname;
    url.pathname = '/postgres';
    admin = new DataSource({ type: 'postgres', url: url.toString(), ssl: false });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    url.pathname = `/${databaseName}`;
    testDatabaseUrl = url.toString();
    db = new DataSource({ type: 'postgres', url: testDatabaseUrl, ssl: false, entities, migrations: migrationsBeforeMeter });
    await db.initialize();
    expect(adminDatabase.length).toBeGreaterThan(1);
  });

  afterAll(async () => {
    await db?.destroy();
    if (admin?.isInitialized) {
      await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [databaseName]);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      await admin.destroy();
    }
  });

  test('applies 1500 incrementally over a database already at 1400 and supports rollback/reapply', async () => {
    expect((await db.runMigrations()).map((migration) => migration.name)).toEqual(migrationsBeforeMeter.map((migration) => migration.name));
    expect((await db.query(`SELECT to_regclass('public.billing_usage_meter_export') AS name`))[0].name).toBeNull();
    await db.destroy();
    db = new DataSource({
      type: 'postgres',
      url: testDatabaseUrl,
      ssl: false,
      entities,
      migrations: [...migrationsBeforeMeter, BillingUsageMeterExport1730000001500],
    });
    await db.initialize();
    expect((await db.runMigrations()).map((migration) => migration.name)).toEqual(['BillingUsageMeterExport1730000001500']);
    expect((await db.query(`SELECT to_regclass('public.billing_usage_meter_export') AS name`))[0].name).toBe('billing_usage_meter_export');
    await db.undoLastMigration();
    expect((await db.query(`SELECT to_regclass('public.billing_usage_meter_export') AS name`))[0].name).toBeNull();
    await db.runMigrations();
    expect((await db.query(`SELECT count(*)::int AS count FROM migrations`))[0].count).toBe(7);
    // Preserve the incremental migration check, then exercise HTTP against the current schema.
    await db.destroy();
    db = new DataSource({ type: 'postgres', url: testDatabaseUrl, ssl: false, entities, migrations: API_MIGRATIONS });
    await db.initialize();
    await db.runMigrations();
  });

  test('serializes concurrent quota reservations per tenant', async () => {
    const userId = randomUUID();
    const tenantId = randomUUID();
    await db.query(`INSERT INTO marketplace_user_entity (id,"auth0Id","displayName",email) VALUES ($1,$2,'Quota','quota@test.invalid')`, [
      userId,
      `quota-${userId}`,
    ]);
    await db.query(`INSERT INTO api_tenant (id,slug,name,type,"personalOwnerId") VALUES ($1,$2,'Quota','personal',$3)`, [
      tenantId,
      `quota-${tenantId}`,
      userId,
    ]);
    const repository = new TypeOrmBillingRepository(db.getRepository(BillingCustomerEntity), db.getRepository(BillingPlanEntity), db);
    const results = await Promise.allSettled([
      repository.reserveRun(tenantId, `run-${randomUUID()}`, 1, 60_000),
      repository.reserveRun(tenantId, `run-${randomUUID()}`, 1, 60_000),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const triggerResults = await Promise.allSettled([
      repository.reserveTrigger(tenantId, `trigger-${randomUUID()}`, 1, new Date()),
      repository.reserveTrigger(tenantId, `trigger-${randomUUID()}`, 1, new Date()),
    ]);
    expect(triggerResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(triggerResults.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  test('concurrent owner demotions cannot leave a tenant without an owner', async () => {
    const userA = randomUUID();
    const userB = randomUUID();
    const tenantId = randomUUID();
    for (const [id, suffix] of [
      [userA, 'a'],
      [userB, 'b'],
    ] as const)
      await db.query(`INSERT INTO marketplace_user_entity (id,"auth0Id","displayName",email) VALUES ($1,$2,'Owner',$3)`, [
        id,
        `owner-${id}`,
        `${suffix}@test.invalid`,
      ]);
    await db.query(`INSERT INTO api_tenant (id,slug,name,type,"personalOwnerId") VALUES ($1,$2,'Owners','personal',$3)`, [
      tenantId,
      `owners-${tenantId}`,
      userA,
    ]);
    await db.query(`INSERT INTO api_tenant_member ("tenantId","userId",role) VALUES ($1,$2,'owner'),($1,$3,'owner')`, [tenantId, userA, userB]);
    const repository = new TypeOrmTenantRepository(db.getRepository(TenantEntity), db.getRepository(TenantMemberEntity), db);
    const results = await Promise.allSettled([repository.setRole(tenantId, userA, userA, 'admin'), repository.setRole(tenantId, userB, userB, 'admin')]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await repository.countOwners(tenantId)).toBe(1);
  });

  test('HTTP billing boundary authenticates and rejects explicit foreign tenants', async () => {
    const previousSecret = process.env.API_JWT_SECRET;
    const previousJobs = process.env.CLOUD_BACKGROUND_JOBS_ENABLED;
    process.env.API_JWT_SECRET = 'postgres-http-test-secret-at-least-32-characters';
    process.env.CLOUD_BACKGROUND_JOBS_ENABLED = 'false';
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({ type: 'postgres', url: testDatabaseUrl, ssl: false, autoLoadEntities: true, synchronize: false }),
        LoggerModule.forRoot({ pinoHttp: { redact: { paths: ['req.headers.authorization'], censor: '[REDACTED]' } } }),
        MarketplaceModule,
      ],
    }).compile();
    const httpApp = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await httpApp.listen(0, '127.0.0.1');
    try {
      const userA = randomUUID();
      const userB = randomUUID();
      const tenantA = randomUUID();
      const tenantB = randomUUID();
      for (const [userId, tenantId, suffix] of [
        [userA, tenantA, 'a'],
        [userB, tenantB, 'b'],
      ] as const) {
        await db.query(`INSERT INTO marketplace_user_entity (id,"auth0Id","displayName",email) VALUES ($1,$2,'HTTP',$3)`, [
          userId,
          `http-${suffix}`,
          `http-${suffix}@test.invalid`,
        ]);
        await db.query(`INSERT INTO api_tenant (id,slug,name,type,"personalOwnerId") VALUES ($1,$2,'HTTP','personal',$3)`, [
          tenantId,
          `http-${tenantId}`,
          userId,
        ]);
        await db.query(`INSERT INTO api_tenant_member ("tenantId","userId",role) VALUES ($1,$2,'owner')`, [tenantId, userId]);
      }
      const token = await moduleRef.get(ApiAccessTokenService).signAccessToken({ sub: 'http-a', name: 'HTTP', email: 'http-a@test.invalid' });
      const address = httpApp.getHttpServer().address() as { port: number };
      const url = `http://127.0.0.1:${address.port}/v1/billing/summary`;
      expect((await fetch(url)).status).toBe(401);
      const own = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': tenantA } });
      expect(own.status).toBe(200);
      expect(((await own.json()) as { entitlement: { plan: string } }).entitlement.plan).toBe('free');
      expect((await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': tenantB } })).status).toBe(403);
      expect((await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': randomUUID() } })).status).toBe(404);

      await db.query(`INSERT INTO api_tenant_member ("tenantId","userId",role) VALUES ($1,$2,'viewer')`, [tenantB, userA]);
      expect((await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': tenantB } })).status).toBe(200);
      await db.query(`UPDATE api_tenant SET status='suspended' WHERE id=$1`, [tenantB]);
      expect((await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': tenantB } })).status).toBe(403);
      await db.query(`UPDATE api_tenant SET status='active' WHERE id=$1`, [tenantB]);

      const listingResponse = await fetch(`http://127.0.0.1:${address.port}/v1/marketplace/listings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'X-Lilka-Tenant-Id': tenantA, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifactRef: `payload-override-${randomUUID()}`,
          version: '1.0.0',
          digest: 'a'.repeat(64),
          priceMinor: 0,
          currency: 'USD',
          licenseCode: 'MIT',
          sellerTenantId: tenantB,
        }),
      });
      expect(listingResponse.status).toBe(201);
      const listing = (await listingResponse.json()) as { id: string; sellerTenantId: string };
      expect(listing.sellerTenantId).toBe(tenantA);
      expect((await db.query(`SELECT "sellerTenantId" FROM marketplace_listing_version WHERE id=$1`, [listing.id]))[0].sellerTenantId).toBe(tenantA);

      expect((await db.query(`SELECT count(*)::int AS count FROM api_tenant WHERE "personalOwnerId"=$1 AND type='personal'`, [userA]))[0].count).toBe(1);
      await expect(db.query(`DELETE FROM marketplace_user_entity WHERE id=$1`, [userA])).rejects.toThrow();
    } finally {
      await httpApp.close();
      if (previousSecret === undefined) delete process.env.API_JWT_SECRET;
      else process.env.API_JWT_SECRET = previousSecret;
      if (previousJobs === undefined) delete process.env.CLOUD_BACKGROUND_JOBS_ENABLED;
      else process.env.CLOUD_BACKGROUND_JOBS_ENABLED = previousJobs;
    }
  });
});
