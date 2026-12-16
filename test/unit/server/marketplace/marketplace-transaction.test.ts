import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { TenantApiKeyEntity } from '@server/marketplace/marketplace/domain/entities/api-key.entity';
import {
  MarketplaceFeePolicyEntity,
  MarketplaceLedgerEntryEntity,
  MarketplaceListingVersionEntity,
  MarketplaceModerationCaseEntity,
  MarketplaceOrderEntity,
  MarketplacePaymentEntity,
  MarketplacePayoutEntity,
  MarketplacePurchaseEntitlementEntity,
  MarketplaceSellerAccountEntity,
} from '@server/marketplace/marketplace/domain/entities/marketplace.entities';
import { ApiKeyService } from '@server/marketplace/marketplace/domain/services/api-key.service';
import { MarketplaceService } from '@server/marketplace/marketplace/domain/services/marketplace.service';
import { MarketplaceEconomicsService } from '@server/marketplace/marketplace/domain/services/marketplace-economics.service';
import { DataSource } from 'typeorm';

describe('paid marketplace transaction', () => {
  let db: DataSource;
  let service: MarketplaceService;
  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [
        TenantApiKeyEntity,
        MarketplaceListingVersionEntity,
        MarketplaceSellerAccountEntity,
        MarketplaceFeePolicyEntity,
        MarketplaceOrderEntity,
        MarketplacePaymentEntity,
        MarketplaceLedgerEntryEntity,
        MarketplacePurchaseEntitlementEntity,
        MarketplacePayoutEntity,
        MarketplaceModerationCaseEntity,
      ],
    }).initialize();
    service = new MarketplaceService(db, new MarketplaceEconomicsService());
  });
  afterEach(async () => {
    await db.destroy();
  });
  const seed = async () => {
    await service.upsertSeller({ tenantId: 'seller-tenant', country: 'BR', onboardingStatus: 'enabled', termsVersion: 'v1', acceptTerms: true });
    await db
      .getRepository(MarketplaceFeePolicyEntity)
      .save({ code: 'standard', version: 1, basisPoints: 1500, minimumMinor: 0, effectiveAt: new Date(), active: true });
    const listing = await service.createListing({
      artifactRef: 'agency:incident',
      version: '1.0.0',
      sellerTenantId: 'seller-tenant',
      digest: 'a'.repeat(64),
      priceMinor: 1000,
      currency: 'brl',
      licenseCode: 'commercial-v1',
    });
    await service.publishListing(listing.id, 'seller-tenant');
    return listing;
  };
  it('does not deliver unpublished packages even to the seller or for a free listing', async () => {
    const listing = await service.createListing({
      artifactRef: 'tool:private-draft',
      version: '1.0.0',
      sellerTenantId: 'seller-tenant',
      digest: 'c'.repeat(64),
      priceMinor: 0,
      currency: 'USD',
      licenseCode: 'MIT',
    });
    await expect(service.requirePackageAccess('seller-tenant', listing.id)).rejects.toThrow('unavailable');
    await expect(service.requirePackageAccess('buyer-tenant', listing.id)).rejects.toThrow('unavailable');
  });
  it('converges duplicate payment and balances sale, payout and refund', async () => {
    const listing = await seed();
    const order = await service.createOrder({ buyerTenantId: 'buyer-tenant', listingVersionId: listing.id, idempotencyKey: 'order-1' });
    expect((await service.createOrder({ buyerTenantId: 'buyer-tenant', listingVersionId: listing.id, idempotencyKey: 'order-1' })).id).toBe(order.id);
    const paid = await service.confirmPayment({ orderId: order.id, providerPaymentId: 'pi_1', providerCreatedAt: new Date(), processorFeeMinor: 30 });
    expect(paid.duplicate).toBe(false);
    expect((await service.confirmPayment({ orderId: order.id, providerPaymentId: 'pi_1', providerCreatedAt: new Date() })).duplicate).toBe(true);
    await expect(service.requirePackageAccess('buyer-tenant', listing.id)).resolves.toBeTruthy();
    const entries = await db.getRepository(MarketplaceLedgerEntryEntity).findBy({ transactionId: paid.payment.id });
    expect(new MarketplaceEconomicsService().balanced(entries)).toBe(true);
    const payout = await service.createPayout({ sellerTenantId: 'seller-tenant', currency: 'BRL', amountMinor: 500, idempotencyKey: 'po-1' });
    expect((await service.createPayout({ sellerTenantId: 'seller-tenant', currency: 'BRL', amountMinor: 500, idempotencyKey: 'po-1' })).id).toBe(payout.id);
    const reversed = await service.reversePayment('pi_1', 'refund');
    expect(reversed.entitlement.status).toBe('revoked');
    await expect(service.requirePackageAccess('buyer-tenant', listing.id)).rejects.toThrow();
    expect((await service.reversePayment('pi_1', 'refund')).duplicate).toBe(true);
  });
  it('requires enabled seller terms and preserves published commercial data', async () => {
    const listing = await service.createListing({
      artifactRef: 'agent:test',
      version: '1.0.0',
      sellerTenantId: 'seller-tenant',
      digest: 'b'.repeat(64),
      priceMinor: 100,
      currency: 'USD',
      licenseCode: 'commercial-v1',
    });
    await expect(service.publishListing(listing.id, 'seller-tenant')).rejects.toThrow();
    await service.upsertSeller({ tenantId: 'seller-tenant', country: 'BR', onboardingStatus: 'enabled', termsVersion: 'v1', acceptTerms: true });
    await service.publishListing(listing.id, 'seller-tenant');
    await expect(service.publishListing(listing.id, 'seller-tenant')).rejects.toThrow();
  });
  it('restores balance on failed payout and reactivates access after a won dispute', async () => {
    const listing = await seed();
    const order = await service.createOrder({ buyerTenantId: 'buyer-tenant', listingVersionId: listing.id, idempotencyKey: 'order-state' });
    await service.confirmPayment({ orderId: order.id, providerPaymentId: 'pi_state', providerCreatedAt: new Date() });
    const payout = await service.createPayout({ sellerTenantId: 'seller-tenant', currency: 'BRL', amountMinor: 800, idempotencyKey: 'payout-state' });
    expect((await service.settlePayout(payout.id, { status: 'failed', failureCode: 'account_closed' })).duplicate).toBe(false);
    expect((await service.settlePayout(payout.id, { status: 'failed' })).duplicate).toBe(true);
    await expect(
      service.createPayout({ sellerTenantId: 'seller-tenant', currency: 'BRL', amountMinor: 800, idempotencyKey: 'payout-retry' }),
    ).resolves.toBeTruthy();
    await service.reversePayment('pi_state', 'dispute');
    await expect(service.requirePackageAccess('buyer-tenant', listing.id)).rejects.toThrow();
    expect((await service.resolveDispute('pi_state', 'won')).duplicate).toBe(false);
    await expect(service.requirePackageAccess('buyer-tenant', listing.id)).resolves.toBeTruthy();
    expect((await service.resolveDispute('pi_state', 'won')).duplicate).toBe(true);
  });
  it('tracks report, takedown and seller appeal without deleting evidence', async () => {
    const listing = await seed();
    const report = await service.reportListing({
      listingVersionId: listing.id,
      reporterTenantId: 'buyer-tenant',
      reasonCode: 'malware',
      details: 'network beacon',
    });
    const decision = await service.decideModeration({ caseId: report.id, decision: 'suspend', reason: 'scanner-confirmed', tenantId: 'seller-tenant' });
    expect(decision.status).toBe('actioned');
    await expect(service.requirePackageAccess('seller-tenant', listing.id)).rejects.toThrow();
    const appeal = await service.appealModeration(report.id, 'seller-tenant', 'false positive evidence');
    expect(appeal.status).toBe('appealed');
    expect(appeal.details).toContain('false positive evidence');
    expect((await service.resolveAppeal(report.id, true, 'clean rescan')).decision).toContain('reinstated');
    await expect(service.requirePackageAccess('seller-tenant', listing.id)).resolves.toBeTruthy();
  });

  it('ApiKeyService reveals once, stores only hash, scopes and revokes tenant-locally', async () => {
    const apiKeys = new ApiKeyService(db);
    const created = await apiKeys.create({ tenantId: 'tenant-a', name: 'CI', scopes: ['runs:create'] });
    expect(created.token.startsWith(`${created.key.prefix}.`)).toBe(true);
    expect(created.key.secretHash).not.toContain(created.token);
    await expect(apiKeys.authenticate(created.token, 'runs:create')).resolves.toMatchObject({ tenantId: 'tenant-a' });
    await expect(apiKeys.authenticate(created.token, 'runs:read')).rejects.toThrow();
    expect(JSON.stringify(await apiKeys.list('tenant-a'))).not.toContain(created.token);
    await apiKeys.revoke('tenant-a', created.key.id);
    await expect(apiKeys.authenticate(created.token, 'runs:create')).rejects.toThrow();
  });
});
