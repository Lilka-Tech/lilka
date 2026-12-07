import { expect, mock, test } from 'bun:test';
import { MarketplaceController } from '@/server/marketplace/marketplace/inbound/marketplace.controller';

test('seller registration cannot override authenticated ownership or provider-managed state', async () => {
  const upsertSeller = mock(async (input: unknown) => input);
  const context = { require: async () => ({ tenantId: 'trusted-tenant', userId: 'trusted-user', role: 'owner' }) };
  const controller = new MarketplaceController({ upsertSeller } as never, {} as never, {} as never, context as never, {} as never);
  await controller.seller('Bearer fixture', 'trusted-tenant', {
    country: 'BR',
    termsVersion: 'v1',
    acceptTerms: true,
    tenantId: 'other-tenant',
    onboardingStatus: 'enabled',
    providerAccountId: 'fake',
    capabilities: ['payouts'],
  } as never);
  expect(upsertSeller.mock.calls[0]?.[0]).toEqual({ tenantId: 'trusted-tenant', country: 'BR', termsVersion: 'v1', acceptTerms: true });
});
test('publication audit actor always comes from authentication', async () => {
  const createSubmission = mock(async (input: unknown) => input);
  const context = { require: async () => ({ tenantId: 'trusted-tenant', userId: 'trusted-user', role: 'owner' }) };
  const controller = new MarketplaceController({} as never, { createSubmission } as never, {} as never, context as never, {} as never);
  await controller.submission('Bearer fixture', 'trusted-tenant', 'key', {
    artifactRef: 'tool:qa',
    version: '1.0.0',
    digest: 'a'.repeat(64),
    priceMinor: 0,
    currency: 'USD',
    licenseCode: 'MIT',
    actorId: 'forged',
    sellerTenantId: 'forged',
  } as never);
  expect(createSubmission.mock.calls[0]?.[0]).toMatchObject({ actorId: 'trusted-user', sellerTenantId: 'trusted-tenant' });
});
