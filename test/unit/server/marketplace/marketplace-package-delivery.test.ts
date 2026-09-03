import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceListingVersionEntity,
  MarketplacePackageSubmissionEntity,
} from '@/server/api/marketplace/domain/entities/marketplace.entities';
import { MarketplacePackageDeliveryService } from '@/server/api/marketplace/domain/services/marketplace-package-delivery.service';

describe('private marketplace package delivery', () => {
  let dataSource: DataSource | null = null;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    dataSource = null;
  });

  it('validates an uploaded digest and promotes it to an immutable key', async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplacePackageSubmissionEntity, MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity],
    });
    await dataSource.initialize();
    const promoted: string[][] = [];
    const storage = {
      createUploadUrl: async (key: string) => `upload:${key}`,
      createDownloadUrl: async () => 'download',
      sha256: async () => ({ digest: 'a'.repeat(64), size: 42, etag: 'etag' }),
      promote: async (from: string, to: string) => {
        promoted.push([from, to]);
      },
    };
    const service = new MarketplacePackageDeliveryService(dataSource, storage as never, {} as never);
    const created = await service.createSubmission({
      sellerTenantId: '00000000-0000-4000-8000-000000000001',
      idempotencyKey: 'submission-1',
      artifactRef: 'skill:paid',
      version: '1.0.0',
      digest: 'a'.repeat(64),
      priceMinor: 1000,
      currency: 'USD',
      licenseCode: 'commercial',
    });
    const confirmed = await service.confirmUpload(created.submission.id, created.submission.sellerTenantId);
    expect(confirmed.status).toBe('awaiting_moderation');
    expect(confirmed.immutableObjectKey).toBe(`marketplace/packages/${'a'.repeat(64)}`);
    expect(promoted).toHaveLength(1);
  });

  it('issues an opaque single-use five-minute ticket', async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplacePackageSubmissionEntity, MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity],
    });
    await dataSource.initialize();
    const listing = { id: '00000000-0000-4000-8000-000000000010', digest: 'b'.repeat(64), objectKey: 'marketplace/packages/b' };
    const storage = {
      createUploadUrl: async () => 'upload',
      createDownloadUrl: async () => 'https://signed.invalid/package',
      sha256: async () => ({ digest: '', size: 0, etag: null }),
      promote: async () => undefined,
    };
    const service = new MarketplacePackageDeliveryService(dataSource, storage as never, { requirePackageAccess: async () => listing } as never);
    const ticket = await service.createTicket('00000000-0000-4000-8000-000000000001', listing.id);
    expect(ticket.token).not.toContain(ticket.ticketId);
    expect(ticket.expiresAt.getTime() - Date.now()).toBeGreaterThan(290_000);
    expect((await service.redeemTicket('00000000-0000-4000-8000-000000000001', ticket.token)).digest).toBe(listing.digest);
    await expect(service.redeemTicket('00000000-0000-4000-8000-000000000001', ticket.token)).rejects.toThrow('expired or already used');
  });
});
