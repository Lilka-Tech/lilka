import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createTRPCClient, httpLink } from '@trpc/client';
import { DataSource } from 'typeorm';
import { AppRegistryModule } from '@/server/api/app-registry/app-registry.module';
import { GoogleIdTokenVerifierService, type VerifiedGoogleIdentity } from '@/server/api/auth/domain/services/google-id-token-verifier.service';
import { BillingModule } from '@/server/api/billing/billing.module';
import { type CheckoutRequest, PaymentProviderContract } from '@/server/api/billing/domain/contracts/payment-provider.contract';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { UsageMeterExportService } from '@/server/api/billing/domain/services/usage-meter-export.service';
import { StripeHttpAdapter } from '@/server/api/billing/outbound/adapters/stripe-http.adapter';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { ApiHealthController } from '@/server/api/shared/api-health.controller';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { TenantMemberEntity } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UsersModule } from '@/server/api/users/users.module';
import { MarketplaceFeePolicyEntity } from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplaceModule } from '@/server/marketplace/marketplace/marketplace.module';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { createMarketplaceHttpTestApp, type MarketplaceHttpTestApp } from './setup';

const JWT_SECRET = 'platform-api-vertical-jwt-secret-at-least-32-chars';
const STRIPE_WEBHOOK_SECRET = 'whsec_platform_api_vertical_test_secret';
const TEAM_PRICE_ID = 'price_team_vertical_test';
const ENTERPRISE_PRICE_ID = 'price_enterprise_vertical_test';
const GOOGLE_CLIENT_ID = '1234567890-verticaltest.apps.googleusercontent.com';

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
  readonly meterEvents: Array<{ identifier: string; eventName: string; customerId: string; value: number }> = [];
  private readonly realVerifier = new StripeHttpAdapter();
  private counter = 0;

  async createCustomer(tenantId: string): Promise<string> {
    return `cus_${tenantId.slice(0, 8)}_${++this.counter}`;
  }

  async createCheckout(input: CheckoutRequest): Promise<{ id: string; url: string }> {
    const id = `cs_test_${++this.counter}`;
    return { id, url: `https://checkout.stripe.test/c/${id}?price=${encodeURIComponent(input.priceId)}&qty=${input.quantity}` };
  }

  async createPortal(customerId: string, returnUrl: string): Promise<{ url: string }> {
    return { url: `https://billing.stripe.test/p/${customerId}?return=${encodeURIComponent(returnUrl)}` };
  }

  async verifyWebhook(rawBody: string, signature: string): Promise<Record<string, unknown>> {
    return this.realVerifier.verifyWebhook(rawBody, signature);
  }

  async reportMeterEvent(input: { identifier: string; eventName: string; customerId: string; value: number; occurredAt: Date }): Promise<string> {
    this.meterEvents.push({
      identifier: input.identifier,
      eventName: input.eventName,
      customerId: input.customerId,
      value: input.value,
    });
    return `mtr_${input.identifier}`;
  }
}

class InMemorySecretVault extends SecretVaultPort {
  private readonly values = new Map<string, string>();

  referenceFor(tenantId: string, secretId: string, version: number): string {
    return `memory://${tenantId}/${secretId}/v${version}`;
  }

  async put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string> {
    const ref = this.referenceFor(tenantId, secretId, version);
    this.values.set(ref, plaintext);
    return ref;
  }

  async get(reference: string): Promise<string> {
    const value = this.values.get(reference);
    if (value === undefined) throw new Error('Vault secret missing');
    return value;
  }

  async delete(reference: string): Promise<void> {
    this.values.delete(reference);
  }
}

function signStripeWebhook(rawBody: string, secret = STRIPE_WEBHOOK_SECRET, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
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

describe('Platform API vertical HTTP/tRPC integration (SQLite)', () => {
  let server: MarketplaceHttpTestApp;
  let dataSource: DataSource;
  const google = new SyntheticGoogleVerifier();
  const stripe = new SyntheticStripeProvider();
  const vault = new InMemorySecretVault();

  const savedEnv = {
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_TEAM_PRICE_ID: process.env.STRIPE_TEAM_PRICE_ID,
    STRIPE_ENTERPRISE_PRICE_ID: process.env.STRIPE_ENTERPRISE_PRICE_ID,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  };

  let ownerAccessToken = '';
  let ownerUserId = '';
  let ownerTenantId = '';
  let memberAccessToken = '';
  let memberUserId = '';
  let memberTenantId = '';

  beforeAll(async () => {
    process.env.STRIPE_WEBHOOK_SECRET = STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_TEAM_PRICE_ID = TEAM_PRICE_ID;
    process.env.STRIPE_ENTERPRISE_PRICE_ID = ENTERPRISE_PRICE_ID;
    process.env.GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID;

    google.register('google-id-owner', {
      externalIdentity: 'google|vertical-owner',
      displayName: 'Alice Owner',
      email: 'alice@vertical.invalid',
      avatarUrl: 'https://avatars.example.invalid/alice.png',
    });
    google.register('google-id-member', {
      externalIdentity: 'google|vertical-member',
      displayName: 'Bob Member',
      email: 'bob@vertical.invalid',
      avatarUrl: null,
    });
    google.register('google-id-desktop', {
      externalIdentity: 'google|vertical-desktop',
      displayName: 'Cara Desktop',
      email: 'cara@vertical.invalid',
      avatarUrl: null,
    });

    server = await createMarketplaceHttpTestApp([UsersModule, TenancyModule, ProjectsModule, BillingModule, AppRegistryModule, MarketplaceModule], {
      jwtSecret: JWT_SECRET,
      apiDevAuth: false,
      controllers: [ApiHealthController],
      providers: [DatabaseReadinessService],
      rawBodyRoutes: ['/webhook/stripe', '/webhook/stripe-marketplace'],
      overrides: [
        { provide: GoogleIdTokenVerifierService, useValue: google },
        { provide: PaymentProviderContract, useValue: stripe },
        { provide: SecretVaultPort, useValue: vault },
      ],
    });
    dataSource = server.moduleRef.get(DataSource);

    await dataSource.getRepository(MarketplaceFeePolicyEntity).save({
      code: 'default-vertical',
      version: 1,
      basisPoints: 1500,
      minimumMinor: 50,
      active: true,
      effectiveAt: new Date('2026-01-01T00:00:00Z'),
    });
  });

  afterAll(async () => {
    await server?.close();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('serves /health and /ready endpoints', async () => {
    const health = await fetch(`${server.baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok', service: 'lilka-api' });

    const ready = await fetch(`${server.baseUrl}/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready', service: 'lilka-api' });
  });

  it('executes Google sign-in, session refresh rotation, sign-out revocation, and desktop PKCE handoff', async () => {
    const anon = createTrpcClient(server.baseUrl);

    const ownerSession = await anon.authRouter.signInWithGoogle.mutate({ idToken: 'google-id-owner' });
    expect(ownerSession.accessToken).toBeString();
    expect(ownerSession.refreshToken).toBeString();
    expect(ownerSession.user.email).toBe('alice@vertical.invalid');

    const refreshed = await anon.authRouter.refreshSession.mutate({ refreshToken: ownerSession.refreshToken });
    expect(refreshed.accessToken).toBeString();
    expect(refreshed.refreshToken).not.toBe(ownerSession.refreshToken);
    // Old refresh token is single-use and cannot be replayed
    await expect(anon.authRouter.refreshSession.mutate({ refreshToken: ownerSession.refreshToken })).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED', httpStatus: 401 },
    });

    ownerAccessToken = refreshed.accessToken;

    const memberSession = await anon.authRouter.signInWithGoogle.mutate({ idToken: 'google-id-member' });
    memberAccessToken = memberSession.accessToken;

    // Desktop PKCE flow: start -> login HTML -> complete -> exchange -> sign-out
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const started = await anon.authRouter.startDesktopSignIn.mutate({ codeChallenge });
    expect(started.requestId).toHaveLength(43);

    const pendingExchange = await anon.authRouter.exchangeDesktopSignIn.mutate({ requestId: started.requestId, codeVerifier });
    expect(pendingExchange).toEqual({ ready: false });

    const loginPage = await fetch(`${server.baseUrl}/v1/auth/desktop/login/${started.requestId}`);
    expect(loginPage.status).toBe(200);
    expect(loginPage.headers.get('cache-control')).toBe('no-store');
    expect(loginPage.headers.get('x-frame-options')).toBe('DENY');
    expect(loginPage.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(await loginPage.text()).toContain('Sign in to Lilka');

    const completed = await fetch(`${server.baseUrl}/v1/auth/desktop/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: started.requestId, credential: 'google-id-desktop' }),
    });
    expect(completed.status).toBe(201);
    expect(await completed.json()).toEqual({ success: true });

    // Wrong verifier is rejected
    await expect(
      anon.authRouter.exchangeDesktopSignIn.mutate({ requestId: started.requestId, codeVerifier: 'wrong-verifier-value-that-is-long-enough-for-pkce-1234' }),
    ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED', httpStatus: 401 } });

    const exchanged = await anon.authRouter.exchangeDesktopSignIn.mutate({ requestId: started.requestId, codeVerifier });
    expect(exchanged.ready).toBe(true);
    expect(exchanged.session.user.email).toBe('cara@vertical.invalid');

    // Replay of consumed desktop sign-in is rejected
    await expect(anon.authRouter.exchangeDesktopSignIn.mutate({ requestId: started.requestId, codeVerifier })).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED', httpStatus: 401 },
    });

    // Sign-out revokes refresh token
    expect(await anon.authRouter.signOut.mutate({ refreshToken: exchanged.session.refreshToken })).toEqual({ success: true });
    await expect(anon.authRouter.refreshSession.mutate({ refreshToken: exchanged.session.refreshToken })).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED', httpStatus: 401 },
    });
  });

  it('persists user profile, preferences revision, public seller redaction, and tenant creation', async () => {
    const ownerTrpc = createTrpcClient(server.baseUrl, { Authorization: `Bearer ${ownerAccessToken}` });
    const memberTrpc = createTrpcClient(server.baseUrl, { Authorization: `Bearer ${memberAccessToken}` });

    const ownerProfile = await ownerTrpc.userRouter.getMyProfile.query();
    ownerUserId = ownerProfile.id;
    expect(ownerProfile.displayName).toBe('Alice Owner');

    const updatedProfile = await ownerTrpc.userRouter.updateMyProfile.mutate({ displayName: 'Alice Lead', bio: 'Platform engineer' });
    expect(updatedProfile.displayName).toBe('Alice Lead');
    expect(updatedProfile.bio).toBe('Platform engineer');

    const initialPrefs = await ownerTrpc.userRouter.getPreferences.query();
    const updatedPrefs = await ownerTrpc.userRouter.updatePreferences.mutate({
      expectedRevision: initialPrefs.revision,
      defaultTemperature: 0.4,
      preferences: { theme: 'ocean' },
    });
    expect(updatedPrefs.revision).toBe(initialPrefs.revision + 1);
    expect(updatedPrefs.defaultTemperature).toBe(0.4);

    // Public seller profile omits private email
    const seller = await createTrpcClient(server.baseUrl).userRouter.getSellerProfile.query(ownerUserId);
    expect(seller.id).toBe(ownerUserId);
    expect(seller.displayName).toBe('Alice Lead');
    expect('email' in seller).toBe(false);

    const memberProfile = await memberTrpc.userRouter.getMyProfile.query();
    memberUserId = memberProfile.id;

    const ownerTenants = await ownerTrpc.tenants.list.query();
    expect(ownerTenants.length).toBeGreaterThanOrEqual(1);
    const personalTenant = ownerTenants.find((tenant: any) => tenant.type === 'personal');
    expect(personalTenant).toBeDefined();

    const org = await ownerTrpc.tenants.createOrganization.mutate({ name: 'Acme Vertical Org' });
    expect(org.type).toBe('organization');
    expect(org.role).toBe('owner');
    ownerTenantId = org.id;

    const memberTenants = await memberTrpc.tenants.list.query();
    memberTenantId = memberTenants[0].id;
    expect(memberTenantId).not.toBe(ownerTenantId);
  });

  it('upgrades tenant via signed Stripe webhook, unlocks AppRegistry launch, and meters usage', async () => {
    const ownerOrgTrpc = createTrpcClient(server.baseUrl, {
      Authorization: `Bearer ${ownerAccessToken}`,
      'X-Lilka-Tenant-Id': ownerTenantId,
    });
    const memberTrpc = createTrpcClient(server.baseUrl, {
      Authorization: `Bearer ${memberAccessToken}`,
      'X-Lilka-Tenant-Id': memberTenantId,
    });

    // Free plan cannot launch coding-agents
    const appsBefore = await ownerOrgTrpc.apps.list.query();
    expect(appsBefore.find((app: any) => app.key === 'coding-agents')?.enabled).toBe(false);
    await expect(ownerOrgTrpc.apps.launch.mutate({ key: 'coding-agents' })).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });

    // Checkout creates customer + returns session URL, portal uses saved customer
    const checkout = await ownerOrgTrpc.billing.checkout.mutate({
      successUrl: 'https://app.lilka.test/billing/success',
      cancelUrl: 'https://app.lilka.test/billing/cancel',
      planCode: 'team',
      quantity: 3,
    });
    expect(checkout.url).toContain('checkout.stripe.test');
    const portal = await ownerOrgTrpc.billing.portal.mutate({ returnUrl: 'https://app.lilka.test/billing' });
    expect(portal.url).toContain('billing.stripe.test');

    // Unsigned / invalid Stripe webhook is rejected
    expect(
      (
        await fetch(`${server.baseUrl}/webhook/stripe`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(400);
    const subEvent = {
      id: 'evt_vertical_team_active',
      type: 'customer.subscription.created',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'sub_vertical_team_1',
          status: 'active',
          current_period_end: Math.floor(Date.now() / 1000) + 86_400 * 30,
          metadata: { tenant_id: ownerTenantId },
          items: { data: [{ price: { id: TEAM_PRICE_ID }, quantity: 3 }] },
        },
      },
    };
    const rawBody = JSON.stringify(subEvent);
    const badSig = await fetch(`${server.baseUrl}/webhook/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' },
      body: rawBody,
    });
    expect(badSig.status).toBe(401);

    // Valid signed Stripe webhook activates team plan idempotently
    const okWebhook = await fetch(`${server.baseUrl}/webhook/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signStripeWebhook(rawBody) },
      body: rawBody,
    });
    expect(okWebhook.status).toBe(200);
    expect(await okWebhook.json()).toEqual({ duplicate: false });

    const duplicateWebhook = await fetch(`${server.baseUrl}/webhook/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signStripeWebhook(rawBody) },
      body: rawBody,
    });
    expect(duplicateWebhook.status).toBe(200);
    expect(await duplicateWebhook.json()).toEqual({ duplicate: true });

    // Entitlements, quota status, REST billing summary, and AppRegistry launch now succeed
    const entitlement = await ownerOrgTrpc.billing.entitlements.query();
    expect(entitlement.plan).toBe('team');
    expect(entitlement.capabilities).toContain('app:coding-agents');
    expect(entitlement.capabilities).toContain('project_secrets');

    const quotaStatus = await ownerOrgTrpc.billing.currentQuotaStatus.query();
    expect(quotaStatus.limits.concurrentRuns).toBeGreaterThan(0);
    expect(quotaStatus.limits.monthlyComputeMs).toBeGreaterThan(0);
    expect(Array.isArray(quotaStatus.warnings)).toBe(true);

    const summaryRes = await fetch(`${server.baseUrl}/v1/billing/summary`, {
      headers: { Authorization: `Bearer ${ownerAccessToken}`, 'X-Lilka-Tenant-Id': ownerTenantId },
    });
    expect(summaryRes.status).toBe(200);
    expect(((await summaryRes.json()) as { entitlement: { plan: string } }).entitlement.plan).toBe('team');

    const appsAfter = await ownerOrgTrpc.apps.list.query();
    expect(appsAfter.find((app: any) => app.key === 'coding-agents')?.enabled).toBe(true);
    const launched = await ownerOrgTrpc.apps.launch.mutate({ key: 'coding-agents' });
    const launchUrl = new URL(launched.url);
    expect(launchUrl.searchParams.get('tenant')).toBe(ownerTenantId);
    expect(launchUrl.searchParams.get('token')?.length).toBeGreaterThan(20);

    // Cross-tenant Stripe replay is forbidden; owner replay succeeds
    await expect(memberTrpc.billing.replayStripeEvent.mutate({ providerEventId: 'evt_vertical_team_active' })).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });
    expect(await ownerOrgTrpc.billing.replayStripeEvent.mutate({ providerEventId: 'evt_vertical_team_active' })).toEqual({ success: true });

    // Usage ledger + REST /v1/usage + meter export checkpoint
    const billingRepo = server.moduleRef.get(BillingRepository);
    const now = new Date();
    expect(
      await billingRepo.recordUsage({ idempotencyKey: 'vertical:compute:1', tenantId: ownerTenantId, metric: 'compute_ms', quantity: 2500, occurredAt: now }),
    ).toBe('created');
    const usageRes = await fetch(`${server.baseUrl}/v1/usage`, {
      headers: { Authorization: `Bearer ${ownerAccessToken}`, 'X-Lilka-Tenant-Id': ownerTenantId },
    });
    expect(usageRes.status).toBe(200);
    expect((await usageRes.json()) as Record<string, number>).toMatchObject({ compute_ms: 2500 });

    const exported = await server.moduleRef.get(UsageMeterExportService).exportPending(10);
    expect(exported.exported).toBe(1);
    expect(stripe.meterEvents[0]).toMatchObject({ eventName: 'lilka_compute_ms', value: 2500 });
  });

  it('enforces project membership, invites, sync, managed secrets, secret sharing, and downgrade read-only policy', async () => {
    // Add member user to owner's org tenant as a member so in-tenant project & secret sharing can be exercised
    await dataSource.getRepository(TenantMemberEntity).save({ tenantId: ownerTenantId, userId: memberUserId, role: 'member' });

    const ownerOrgTrpc = createTrpcClient(server.baseUrl, {
      Authorization: `Bearer ${ownerAccessToken}`,
      'X-Lilka-Tenant-Id': ownerTenantId,
    });
    const memberOrgTrpc = createTrpcClient(server.baseUrl, {
      Authorization: `Bearer ${memberAccessToken}`,
      'X-Lilka-Tenant-Id': ownerTenantId,
    });
    const memberForeignTrpc = createTrpcClient(server.baseUrl, {
      Authorization: `Bearer ${memberAccessToken}`,
      'X-Lilka-Tenant-Id': memberTenantId,
    });

    const project = await ownerOrgTrpc.projectRouter.createProject.mutate({
      name: 'Vertical API Project',
      visibility: 'shared',
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
    expect(project.version).toBe(1);
    expect((await ownerOrgTrpc.projectRouter.listMyProjects.query()).some((item: any) => item.id === project.id)).toBe(true);

    // Sync increments version and detects stale version conflicts
    const synced = await ownerOrgTrpc.projectRouter.syncProject.mutate({
      id: project.id,
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
    expect(synced.status).toBe('ok');
    expect(synced.version).toBe(2);

    const conflict = await ownerOrgTrpc.projectRouter.syncProject.mutate({
      id: project.id,
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
    expect(conflict.status).toBe('conflict');

    // Invite create -> rotate -> join -> member role management
    const firstInvite = await ownerOrgTrpc.projectRouter.createProjectInvite.mutate(project.id);
    expect(firstInvite.token.length).toBeGreaterThanOrEqual(40);
    const rotatedInvite = await ownerOrgTrpc.projectRouter.rotateProjectInvite.mutate({ projectId: project.id, inviteId: firstInvite.id });
    expect(rotatedInvite.token).not.toBe(firstInvite.token);

    // Old rotated token cannot be used; new token joins member as non_manager
    await expect(memberOrgTrpc.projectRouter.joinByInvite.mutate({ token: firstInvite.token })).rejects.toMatchObject({
      data: { httpStatus: 404 },
    });
    const joined = await memberOrgTrpc.projectRouter.joinByInvite.mutate({ token: rotatedInvite.token });
    expect(joined.id).toBe(project.id);

    const members = await ownerOrgTrpc.projectRouter.listProjectMembers.query(project.id);
    expect(members.map((m: any) => m.userId)).toContain(memberUserId);

    // Managed project secrets: manager can create, non_manager cannot create/reveal project secret
    const createdProjectSecret = await ownerOrgTrpc.projectSecretRouter.createProjectSecret.mutate({
      projectId: project.id,
      name: 'OPENAI_API_KEY',
      value: 'sk-vertical-project-secret',
    });
    expect(createdProjectSecret.id).toBeString();

    const projectSecrets = await ownerOrgTrpc.projectSecretRouter.listProjectSecrets.query({ projectId: project.id });
    expect(projectSecrets).toHaveLength(1);
    expect(JSON.stringify(projectSecrets)).not.toContain('sk-vertical-project-secret');
    expect(await ownerOrgTrpc.projectSecretRouter.revealProjectSecret.mutate({ projectId: project.id, secretId: createdProjectSecret.id })).toEqual({
      value: 'sk-vertical-project-secret',
    });

    await expect(
      memberOrgTrpc.projectSecretRouter.createProjectSecret.mutate({ projectId: project.id, name: 'NON_MGR', value: 'blocked' }),
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN', httpStatus: 403 } });

    // User-in-project secret: any project member can manage their own
    const userProjectSecret = await memberOrgTrpc.projectSecretRouter.createUserProjectSecret.mutate({
      projectId: project.id,
      name: 'PERSONAL_PROJ_TOKEN',
      value: 'user-proj-val',
    });
    expect(await memberOrgTrpc.projectSecretRouter.revealUserProjectSecret.mutate({ projectId: project.id, secretId: userProjectSecret.id })).toEqual({
      value: 'user-proj-val',
    });

    // Personal secret + in-tenant sharing + unsharing
    const personalSecret = await ownerOrgTrpc.projectSecretRouter.createUserSecret.mutate({
      name: 'SHARED_ANTHROPIC_KEY',
      value: 'sk-shared-secret-value',
    });
    const share = await ownerOrgTrpc.projectSecretRouter.shareSecret.mutate({
      secretId: personalSecret.id,
      granteeUserId: memberUserId,
    });
    expect(share.granteeUserId).toBe(memberUserId);

    const sharedList = await memberOrgTrpc.projectSecretRouter.listSecretsSharedWithMe.query();
    expect(sharedList.some((entry: any) => entry.secretId === personalSecret.id)).toBe(true);
    expect(await memberOrgTrpc.projectSecretRouter.revealSharedSecret.mutate({ secretId: personalSecret.id })).toEqual({
      value: 'sk-shared-secret-value',
    });

    // Cross-tenant reveal of share is denied
    await expect(memberForeignTrpc.projectSecretRouter.revealSharedSecret.mutate({ secretId: personalSecret.id })).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });

    await ownerOrgTrpc.projectSecretRouter.unshareSecret.mutate({ secretId: personalSecret.id, granteeUserId: memberUserId });
    await expect(memberOrgTrpc.projectSecretRouter.revealSharedSecret.mutate({ secretId: personalSecret.id })).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });

    // Downgrade subscription to canceled: write blocked (403), read remains permitted (SEC-11/AD-011)
    const cancelBody = JSON.stringify({
      id: 'evt_vertical_team_canceled',
      type: 'customer.subscription.deleted',
      created: Math.floor(Date.now() / 1000) + 10,
      data: {
        object: {
          id: 'sub_vertical_team_1',
          status: 'canceled',
          metadata: { tenant_id: ownerTenantId },
          items: { data: [{ price: { id: TEAM_PRICE_ID }, quantity: 3 }] },
        },
      },
    });
    expect(
      (
        await fetch(`${server.baseUrl}/webhook/stripe`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'stripe-signature': signStripeWebhook(cancelBody) },
          body: cancelBody,
        })
      ).status,
    ).toBe(200);

    await expect(
      ownerOrgTrpc.projectSecretRouter.createProjectSecret.mutate({ projectId: project.id, name: 'AFTER_DOWNGRADE', value: 'blocked' }),
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN', httpStatus: 403 } });
    expect(await ownerOrgTrpc.projectSecretRouter.revealProjectSecret.mutate({ projectId: project.id, secretId: createdProjectSecret.id })).toEqual({
      value: 'sk-vertical-project-secret',
    });

    // Revoke invite & remove member
    await ownerOrgTrpc.projectRouter.revokeProjectInvite.mutate({ projectId: project.id, inviteId: rotatedInvite.id });
    await ownerOrgTrpc.projectRouter.removeProjectMember.mutate({ projectId: project.id, userId: memberUserId });
  });

  it('exercises Marketplace REST listings, orders, moderation, and tenant API key lifecycle', async () => {
    const ownerHeaders = {
      Authorization: `Bearer ${ownerAccessToken}`,
      'X-Lilka-Tenant-Id': ownerTenantId,
      'content-type': 'application/json',
    };
    const buyerHeaders = {
      Authorization: `Bearer ${memberAccessToken}`,
      'X-Lilka-Tenant-Id': memberTenantId,
      'content-type': 'application/json',
    };

    const sellerRes = await fetch(`${server.baseUrl}/v1/marketplace/seller`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ country: 'US', termsVersion: '2026-01', acceptTerms: true }),
    });
    expect(sellerRes.status).toBe(201);

    const createListingRes = await fetch(`${server.baseUrl}/v1/marketplace/listings`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        artifactRef: 'acme/vertical-plugin',
        version: '1.0.0',
        digest: 'a'.repeat(64),
        priceMinor: 0,
        currency: 'USD',
        licenseCode: 'MIT',
        artifactType: 'plugin',
      }),
    });
    expect(createListingRes.status).toBe(201);
    const listing = (await createListingRes.json()) as { id: string; status: string };
    expect(listing.status).toBe('draft');

    // Draft listing is hidden from public catalog
    expect((await fetch(`${server.baseUrl}/v1/marketplace/listings/${listing.id}`)).status).toBe(404);

    // Publish listing
    const publishRes = await fetch(`${server.baseUrl}/v1/marketplace/listings/${listing.id}/publish`, {
      method: 'POST',
      headers: { Authorization: ownerHeaders.Authorization, 'X-Lilka-Tenant-Id': ownerHeaders['X-Lilka-Tenant-Id'] },
    });
    expect(publishRes.status).toBe(201);

    const browseRes = await fetch(`${server.baseUrl}/v1/marketplace/listings?artifactType=plugin&query=vertical-plugin`);
    expect(browseRes.status).toBe(200);
    const browsed = (await browseRes.json()) as Array<{ id: string }>;
    expect(browsed.some((entry) => entry.id === listing.id)).toBe(true);

    // Seller cannot buy own listing
    const selfOrder = await fetch(`${server.baseUrl}/v1/marketplace/orders`, {
      method: 'POST',
      headers: { ...ownerHeaders, 'Idempotency-Key': 'self-order-1' },
      body: JSON.stringify({ listingVersionId: listing.id }),
    });
    expect(selfOrder.status).toBe(400);

    // Buyer creates idempotent order
    const order1Res = await fetch(`${server.baseUrl}/v1/marketplace/orders`, {
      method: 'POST',
      headers: { ...buyerHeaders, 'Idempotency-Key': 'buyer-order-1' },
      body: JSON.stringify({ listingVersionId: listing.id }),
    });
    expect(order1Res.status).toBe(201);
    const order1 = (await order1Res.json()) as { id: string };

    const order2Res = await fetch(`${server.baseUrl}/v1/marketplace/orders`, {
      method: 'POST',
      headers: { ...buyerHeaders, 'Idempotency-Key': 'buyer-order-1' },
      body: JSON.stringify({ listingVersionId: listing.id }),
    });
    expect(order2Res.status).toBe(201);
    expect(((await order2Res.json()) as { id: string }).id).toBe(order1.id);

    const purchasesRes = await fetch(`${server.baseUrl}/v1/marketplace/purchases`, { headers: buyerHeaders });
    expect(purchasesRes.status).toBe(200);
    expect(((await purchasesRes.json()) as Array<{ id: string }>).some((order) => order.id === order1.id)).toBe(true);

    const salesRes = await fetch(`${server.baseUrl}/v1/marketplace/sales`, { headers: ownerHeaders });
    expect(salesRes.status).toBe(200);
    expect(((await salesRes.json()) as Array<{ id: string }>).some((order) => order.id === order1.id)).toBe(true);

    // Tenant API key lifecycle + scope authentication against /v1/usage
    const createKeyRes = await fetch(`${server.baseUrl}/v1/marketplace/api-keys`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'vertical-usage-reader', scopes: ['usage:read'] }),
    });
    expect(createKeyRes.status).toBe(201);
    const createdKey = (await createKeyRes.json()) as { id: string; token: string };
    expect(createdKey.token.startsWith('lk_')).toBe(true);

    const apiKeyUsage = await fetch(`${server.baseUrl}/v1/usage`, {
      headers: { Authorization: `Bearer ${createdKey.token}`, 'X-Lilka-Tenant-Id': ownerTenantId },
    });
    expect(apiKeyUsage.status).toBe(200);

    // API key cannot cross into another tenant
    const foreignApiKeyUsage = await fetch(`${server.baseUrl}/v1/usage`, {
      headers: { Authorization: `Bearer ${createdKey.token}`, 'X-Lilka-Tenant-Id': memberTenantId },
    });
    expect(foreignApiKeyUsage.status).toBe(401);

    // Revoke key and verify immediate rejection
    const revokeRes = await fetch(`${server.baseUrl}/v1/marketplace/api-keys/${createdKey.id}`, {
      method: 'DELETE',
      headers: { Authorization: ownerHeaders.Authorization, 'X-Lilka-Tenant-Id': ownerHeaders['X-Lilka-Tenant-Id'] },
    });
    expect(revokeRes.status).toBe(200);

    const revokedUsage = await fetch(`${server.baseUrl}/v1/usage`, {
      headers: { Authorization: `Bearer ${createdKey.token}`, 'X-Lilka-Tenant-Id': ownerTenantId },
    });
    expect(revokedUsage.status).toBe(401);
  });
});
