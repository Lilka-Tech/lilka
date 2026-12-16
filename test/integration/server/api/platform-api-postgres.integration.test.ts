import 'reflect-metadata';
import { afterAll, beforeAll, expect, it } from 'bun:test';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createTRPCClient, httpLink } from '@trpc/client';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { AppRegistryModule } from '@/server/api/app-registry/app-registry.module';
import { AuthModule } from '@/server/api/auth/auth.module';
import { GoogleIdTokenVerifierService, type VerifiedGoogleIdentity } from '@/server/api/auth/domain/services/google-id-token-verifier.service';
import { BillingModule } from '@/server/api/billing/billing.module';
import { type CheckoutRequest, PaymentProviderContract } from '@/server/api/billing/domain/contracts/payment-provider.contract';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { StripeHttpAdapter } from '@/server/api/billing/outbound/adapters/stripe-http.adapter';
import { API_ENTITIES } from '@/server/api/database/entities.registry';
import { API_MIGRATIONS } from '@/server/api/database/migrations.registry';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { ApiHealthController } from '@/server/api/shared/api-health.controller';
import { ApiHttpExceptionMiddleware } from '@/server/api/shared/api-http-exception.middleware';
import { PublicApiExceptionFilter } from '@/server/api/shared/public-api-exception.filter';
import { formatPublicApiTrpcError } from '@/server/api/shared/public-trpc-error.formatter';
import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
import { EncryptedFileVault, SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { TenantMemberEntity } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { MarketplaceTrpcContext } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from '@/server/api/users/users.module';
import { MarketplaceModule } from '@/server/marketplace/marketplace/marketplace.module';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { requireOrSkipPostgresDescribe, resolvePostgresUrl } from '../../../harnesses/postgres.harness';

const JWT_SECRET = 'platform-api-postgres-jwt-secret-at-least-32-chars';
const STRIPE_WEBHOOK_SECRET = 'whsec_platform_api_postgres_secret';
const TEAM_PRICE_ID = 'price_team_pg_vertical';

class SyntheticGoogleVerifier {
  private readonly identities = new Map<string, VerifiedGoogleIdentity>();

  register(token: string, identity: VerifiedGoogleIdentity) {
    this.identities.set(token, identity);
  }

  async verify(idToken: string): Promise<VerifiedGoogleIdentity> {
    const identity = this.identities.get(idToken);
    if (!identity) throw new Error('Invalid Google ID token');
    return identity;
  }
}

class SyntheticStripeProvider extends PaymentProviderContract {
  private readonly realVerifier = new StripeHttpAdapter();
  private counter = 0;

  async createCustomer(tenantId: string): Promise<string> {
    return `cus_pg_${tenantId.slice(0, 8)}_${++this.counter}`;
  }

  async createCheckout(input: CheckoutRequest): Promise<{ id: string; url: string }> {
    return { id: `cs_pg_${++this.counter}`, url: `https://checkout.stripe.test/pg/${input.priceId}` };
  }

  async createPortal(customerId: string): Promise<{ url: string }> {
    return { url: `https://billing.stripe.test/pg/${customerId}` };
  }

  async verifyWebhook(rawBody: string, signature: string): Promise<Record<string, unknown>> {
    return this.realVerifier.verifyWebhook(rawBody, signature);
  }

  async reportMeterEvent(input: { identifier: string }): Promise<string> {
    return `mtr_${input.identifier}`;
  }
}

function signStripeWebhook(rawBody: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

function createTrpcClient(baseUrl: string, headers: Record<string, string> = {}) {
  return createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
        headers: () => headers,
      }),
    ],
  });
}

const suite = requireOrSkipPostgresDescribe();

suite('Platform API vertical integration (PostgreSQL migrations, locks, journal & HTTP/tRPC)', () => {
  const databaseName = `lilka_api_vert_${randomUUID().replaceAll('-', '')}`;
  const google = new SyntheticGoogleVerifier();
  const stripe = new SyntheticStripeProvider();

  let admin: DataSource;
  let migrationDb: DataSource;
  let app: NestFastifyApplication;
  let baseUrl: string;
  let vaultRoot: string;
  let vault: EncryptedFileVault;

  const savedEnv = {
    API_DEV_AUTH: process.env.API_DEV_AUTH,
    API_JWT_SECRET: process.env.API_JWT_SECRET,
    CLOUD_BACKGROUND_JOBS_ENABLED: process.env.CLOUD_BACKGROUND_JOBS_ENABLED,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_TEAM_PRICE_ID: process.env.STRIPE_TEAM_PRICE_ID,
  };

  beforeAll(async () => {
    const adminUrl = resolvePostgresUrl()!;
    const parsed = new URL(adminUrl);
    parsed.pathname = '/postgres';
    admin = new DataSource({ type: 'postgres', url: parsed.toString(), ssl: false });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${databaseName}"`);

    parsed.pathname = `/${databaseName}`;
    const testDatabaseUrl = parsed.toString();

    migrationDb = new DataSource({
      type: 'postgres',
      url: testDatabaseUrl,
      ssl: false,
      entities: API_ENTITIES,
      migrations: API_MIGRATIONS,
    });
    await migrationDb.initialize();
    const applied = await migrationDb.runMigrations();
    expect(applied.length).toBe(API_MIGRATIONS.length);

    vaultRoot = await mkdtemp(path.join(tmpdir(), 'lilka-api-pg-vault-'));
    vault = new EncryptedFileVault(vaultRoot, randomBytes(32));

    delete process.env.API_DEV_AUTH;
    process.env.API_JWT_SECRET = JWT_SECRET;
    process.env.CLOUD_BACKGROUND_JOBS_ENABLED = 'false';
    process.env.STRIPE_WEBHOOK_SECRET = STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_TEAM_PRICE_ID = TEAM_PRICE_ID;

    google.register('pg-owner-token', {
      externalIdentity: 'google|pg-vertical-owner',
      displayName: 'PG Owner',
      email: 'pg-owner@vertical.invalid',
      avatarUrl: null,
    });
    google.register('pg-member-token', {
      externalIdentity: 'google|pg-vertical-member',
      displayName: 'PG Member',
      email: 'pg-member@vertical.invalid',
      avatarUrl: null,
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          url: testDatabaseUrl,
          ssl: false,
          autoLoadEntities: true,
          synchronize: false,
        }),
        TRPCModule.forRoot({
          context: MarketplaceTrpcContext,
          globalMiddlewares: [ApiHttpExceptionMiddleware],
          errorFormatter: formatPublicApiTrpcError,
        }),
        LoggerModule.forRoot({
          pinoHttp: {
            level: 'silent',
            redact: { paths: ['req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' },
          },
        }),
        AuthModule,
        UsersModule,
        TenancyModule,
        ProjectsModule,
        BillingModule,
        AppRegistryModule,
        MarketplaceModule,
      ],
      controllers: [ApiHealthController],
      providers: [ApiHttpExceptionMiddleware, DatabaseReadinessService, MarketplaceTrpcContext, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
    })
      .overrideProvider(GoogleIdTokenVerifierService)
      .useValue(google)
      .overrideProvider(PaymentProviderContract)
      .useValue(stripe)
      .overrideProvider(SecretVaultPort)
      .useValue(vault)
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    const rawBody = (await import('fastify-raw-body')).default;
    await app.register(rawBody, { field: 'rawBody', global: false, routes: ['/webhook/stripe', '/webhook/stripe-marketplace'] });
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app?.close();
    await migrationDb?.destroy();
    if (admin?.isInitialized) {
      await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [databaseName]);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      await admin.destroy();
    }
    if (vaultRoot) await rm(vaultRoot, { recursive: true, force: true });
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('runs auth, org provisioning, signed Stripe upgrade, advisory-locked quota, and journaled encrypted secrets on PostgreSQL', async () => {
    expect((await (await fetch(`${baseUrl}/ready`)).json()) as { status: string }).toEqual({ status: 'ready', service: 'lilka-api' });

    const anon = createTrpcClient(baseUrl);
    const ownerSession = await anon.authRouter.signInWithGoogle.mutate({ idToken: 'pg-owner-token' });
    const memberSession = await anon.authRouter.signInWithGoogle.mutate({ idToken: 'pg-member-token' });

    const ownerTrpc = createTrpcClient(baseUrl, { Authorization: `Bearer ${ownerSession.accessToken}` });
    const memberTrpc = createTrpcClient(baseUrl, { Authorization: `Bearer ${memberSession.accessToken}` });

    const memberProfile = await memberTrpc.userRouter.getMyProfile.query();
    const org = await ownerTrpc.tenants.createOrganization.mutate({ name: 'PG Vertical Org' });
    await migrationDb.getRepository(TenantMemberEntity).save({ tenantId: org.id, userId: memberProfile.id, role: 'member' });

    // Upgrade organization via signed Stripe webhook on PostgreSQL
    const rawBody = JSON.stringify({
      id: 'evt_pg_vertical_team',
      type: 'customer.subscription.created',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'sub_pg_vertical_team',
          status: 'active',
          current_period_end: Math.floor(Date.now() / 1000) + 86_400 * 30,
          metadata: { tenant_id: org.id },
          items: { data: [{ price: { id: TEAM_PRICE_ID }, quantity: 2 }] },
        },
      },
    });
    const webhookRes = await fetch(`${baseUrl}/webhook/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signStripeWebhook(rawBody) },
      body: rawBody,
    });
    expect(webhookRes.status).toBe(200);
    expect(await webhookRes.json()).toEqual({ duplicate: false });

    const ownerOrgTrpc = createTrpcClient(baseUrl, {
      Authorization: `Bearer ${ownerSession.accessToken}`,
      'X-Lilka-Tenant-Id': org.id,
    });
    const memberOrgTrpc = createTrpcClient(baseUrl, {
      Authorization: `Bearer ${memberSession.accessToken}`,
      'X-Lilka-Tenant-Id': org.id,
    });

    // App launch enabled after subscription upgrade
    const launch = await ownerOrgTrpc.apps.launch.mutate({ key: 'coding-agents' });
    expect(new URL(launch.url).searchParams.get('tenant')).toBe(org.id);

    // Project create + invite with SELECT ... FOR UPDATE on PostgreSQL
    const project = await ownerOrgTrpc.projectRouter.createProject.mutate({
      name: 'PG Vertical Project',
      visibility: 'shared',
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
    const invite = await ownerOrgTrpc.projectRouter.createProjectInvite.mutate(project.id);
    const joined = await memberOrgTrpc.projectRouter.joinByInvite.mutate({ token: invite.token });
    expect(joined.id).toBe(project.id);

    // Managed project secret exercises real PostgreSQL SecretVaultJournalService + EncryptedFileVault
    const secret = await ownerOrgTrpc.projectSecretRouter.createProjectSecret.mutate({
      projectId: project.id,
      name: 'PG_VERTICAL_KEY',
      value: 'pg-encrypted-value',
    });
    expect(await ownerOrgTrpc.projectSecretRouter.revealProjectSecret.mutate({ projectId: project.id, secretId: secret.id })).toEqual({
      value: 'pg-encrypted-value',
    });

    const journalRows = await migrationDb.getRepository(SecretVaultJournalEntity).findBy({ tenantId: org.id, secretId: secret.id });
    expect(journalRows.length).toBeGreaterThanOrEqual(1);
    expect(journalRows.some((row) => row.state === 'active')).toBe(true);

    // Revoke marks journal retired and deletes encrypted file
    await ownerOrgTrpc.projectSecretRouter.revokeProjectSecret.mutate({ projectId: project.id, secretId: secret.id });
    await expect(ownerOrgTrpc.projectSecretRouter.revealProjectSecret.mutate({ projectId: project.id, secretId: secret.id })).rejects.toMatchObject({
      data: { code: 'BAD_REQUEST', httpStatus: 400 },
    });

    // Real PostgreSQL pg_advisory_xact_lock serializes concurrent run quota reservations
    const billingRepo = app.get(BillingRepository);
    const settled = await Promise.allSettled([
      billingRepo.reserveRun(org.id, `pg-run-${randomUUID()}`, 1, 60_000),
      billingRepo.reserveRun(org.id, `pg-run-${randomUUID()}`, 1, 60_000),
    ]);
    expect(settled.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1);
    expect(settled.filter((entry) => entry.status === 'rejected')).toHaveLength(1);
  });
});
