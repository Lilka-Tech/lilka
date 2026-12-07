import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceListingVersionEntity,
  MarketplacePackageSubmissionEntity,
  MarketplacePurchaseEntitlementEntity,
} from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplaceService } from '@/server/marketplace/marketplace/domain/services/marketplace.service';
import { MarketplacePackageDeliveryService } from '@/server/marketplace/marketplace/domain/services/marketplace-package-delivery.service';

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
      readObject: async () => new Uint8Array([1]),
      createUploadUrl: async (key: string) => `upload:${key}`,
      createDownloadUrl: async () => 'download',
      sha256: async () => ({ digest: 'a'.repeat(64), size: 42, etag: 'etag' }),
      promote: async (from: string, to: string) => {
        promoted.push([from, to]);
      },
    };
    const service = new MarketplacePackageDeliveryService(
      dataSource,
      storage as never,
      {} as never,
      {} as never,
      { validate: async (_bytes: unknown, _type: unknown, metadata: unknown) => metadata } as never,
    );
    const created = await service.createSubmission({
      sellerTenantId: '00000000-0000-4000-8000-000000000001',
      actorId: 'user-a',
      pluginMetadata: { artifactType: 'tool', reportVersion: 1, compatibilityReport: {}, permissionSummary: {}, redistributionAttested: true },
      idempotencyKey: 'submission-1',
      artifactRef: 'skill:paid',
      version: '1.0.0',
      digest: 'a'.repeat(64),
      priceMinor: 1000,
      currency: 'USD',
      licenseCode: 'commercial',
    });
    expect(created.submission.commercial.redistributionAttestation).toMatchObject({
      actorId: 'user-a',
      tenantId: created.submission.sellerTenantId,
      termsVersion: 'redistribution-v1',
      artifactRef: 'skill:paid',
      artifactVersion: '1.0.0',
      digest: 'a'.repeat(64),
    });
    expect(Number.isFinite(Date.parse(created.submission.commercial.redistributionAttestation!.acceptedAt))).toBe(true);
    await expect(
      service.createSubmission({
        sellerTenantId: created.submission.sellerTenantId,
        actorId: 'user-a',
        idempotencyKey: 'denied',
        artifactRef: 'tool:denied',
        version: '1.0.0',
        digest: 'a'.repeat(64),
        priceMinor: 0,
        currency: 'USD',
        licenseCode: 'MIT',
      }),
    ).rejects.toThrow('Explicit redistribution attestation');
    await expect(
      service.createSubmission({
        sellerTenantId: created.submission.sellerTenantId,
        actorId: 'user-a',
        idempotencyKey: 'free-retired',
        artifactRef: 'tool:free',
        version: '1.0.0',
        digest: 'a'.repeat(64),
        priceMinor: 0,
        currency: 'USD',
        licenseCode: 'MIT',
        pluginMetadata: { redistributionAttested: true },
      }),
    ).rejects.toThrow('Publish to GitHub');
    expect(await dataSource.getRepository(MarketplacePackageSubmissionEntity).count()).toBe(1);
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
  it('publishes only after artifact verification and keeps confirmation idempotent', async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplacePackageSubmissionEntity, MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity],
    });
    await dataSource.initialize();
    const listingRepo = dataSource.getRepository(MarketplaceListingVersionEntity);
    const submissionRepo = dataSource.getRepository(MarketplacePackageSubmissionEntity);
    const tenant = '00000000-0000-4000-8000-000000000001';
    const listing = await listingRepo.save(
      listingRepo.create({
        artifactRef: 'local.tool.confirm',
        version: '1.0.0',
        sellerTenantId: tenant,
        digest: 'a'.repeat(64),
        artifactType: 'tool',
        priceMinor: 0,
        currency: 'USD',
        licenseCode: 'MIT',
      }),
    );
    const submission = await submissionRepo.save(
      submissionRepo.create({
        sellerTenantId: tenant,
        idempotencyKey: 'confirm',
        artifactRef: listing.artifactRef,
        version: listing.version,
        declaredDigest: listing.digest,
        artifactType: 'tool',
        temporaryObjectKey: 'temporary/owned',
        immutableObjectKey: 'immutable/owned',
        listingVersionId: listing.id,
        status: 'awaiting_moderation',
      }),
    );
    let verified = 0;
    let rejectArtifact = true;
    let reads = 0;
    const bytes = new Uint8Array([9, 8, 7]);
    const service = new MarketplacePackageDeliveryService(
      dataSource,
      {
        readObject: async (key: string) => {
          reads++;
          expect(key).toBe('immutable/owned');
          return bytes;
        },
      } as never,
      {} as never,
      {} as never,
      undefined,
      {
        verifyMergedPublication: async (candidate: MarketplacePackageSubmissionEntity, sha: string, archive: Uint8Array) => {
          verified++;
          expect(candidate.id).toBe(submission.id);
          expect(sha).toBe('b'.repeat(40));
          expect(archive).toBe(bytes);
          if (rejectArtifact) throw new Error('Published file differs');
        },
      } as never,
    );
    await expect(service.confirmPublication(submission.id, 'b'.repeat(40))).rejects.toThrow('not publishing');
    expect(reads).toBe(0);
    expect(verified).toBe(0);
    await submissionRepo.update(submission.id, { status: 'publishing' });
    await expect(service.confirmPublication(submission.id, 'b'.repeat(40))).rejects.toThrow('Published file differs');
    expect((await listingRepo.findOneByOrFail({ id: listing.id })).status).toBe('draft');
    expect((await submissionRepo.findOneByOrFail({ id: submission.id })).status).toBe('publishing');
    rejectArtifact = false;
    expect((await service.confirmPublication(submission.id, 'b'.repeat(40))).status).toBe('published');
    const published = await listingRepo.findOneByOrFail({ id: listing.id });
    expect(published.status).toBe('published');
    expect(published.objectKey).toBe('immutable/owned');
    expect((await service.confirmPublication(submission.id, 'b'.repeat(40))).publicationRef).toBe('b'.repeat(40));
    await expect(service.confirmPublication(submission.id, 'c'.repeat(40))).rejects.toThrow('another commit');
    expect(verified).toBe(2);
    expect(reads).toBe(2);
  });

  for (const change of ['refund', 'dispute', 'moderation', 'digest', 'objectKey'] as const) {
    it(`revalidates ${change} before consuming a previously issued ticket`, async () => {
      dataSource = new DataSource({
        type: 'sqlite',
        database: ':memory:',
        synchronize: true,
        entities: [MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity, MarketplacePurchaseEntitlementEntity],
      });
      await dataSource.initialize();
      const listings = dataSource.getRepository(MarketplaceListingVersionEntity);
      const entitlements = dataSource.getRepository(MarketplacePurchaseEntitlementEntity);
      const buyer = '00000000-0000-4000-8000-000000000002';
      const listing = await listings.save(
        listings.create({
          artifactRef: 'owned.ticket.tool',
          version: '1.0.0',
          sellerTenantId: '00000000-0000-4000-8000-000000000001',
          digest: 'c'.repeat(64),
          objectKey: 'immutable/owned',
          artifactType: 'tool',
          priceMinor: 1000,
          currency: 'USD',
          licenseCode: 'MIT',
          status: 'published',
        }),
      );
      const entitlement = await entitlements.save(
        entitlements.create({
          buyerTenantId: buyer,
          listingVersionId: listing.id,
          orderId: '00000000-0000-4000-8000-000000000003',
          paymentId: '00000000-0000-4000-8000-000000000004',
          status: 'active',
        }),
      );
      let signed = 0;
      const service = new MarketplacePackageDeliveryService(
        dataSource,
        {
          createDownloadUrl: async () => {
            signed++;
            return 'https://signed.invalid/package';
          },
        } as never,
        new MarketplaceService(dataSource, {} as never),
      );
      const ticket = await service.createTicket(buyer, listing.id);
      if (change === 'refund' || change === 'dispute') await entitlements.update(entitlement.id, { status: change === 'refund' ? 'revoked' : 'suspended' });
      else if (change === 'moderation') await listings.update(listing.id, { status: 'suspended' });
      else await listings.update(listing.id, { [change]: change === 'digest' ? 'd'.repeat(64) : 'immutable/replaced' });
      await expect(service.redeemTicket(buyer, ticket.token)).rejects.toThrow();
      expect(signed).toBe(0);
      expect((await dataSource.getRepository(MarketplaceDownloadTicketEntity).findOneByOrFail({ id: ticket.ticketId })).consumedAt).toBeNull();
    });
  }

  it('keeps a ticket available after signing failure and rejects another tenant', async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity],
    });
    await dataSource.initialize();
    const buyer = '00000000-0000-4000-8000-000000000002';
    const listing = { id: '00000000-0000-4000-8000-000000000010', digest: 'b'.repeat(64), objectKey: 'immutable/owned' };
    let fails = true;
    const service = new MarketplacePackageDeliveryService(
      dataSource,
      {
        createDownloadUrl: async () => {
          if (fails) throw new Error('Owned signing failure');
          return 'https://signed.invalid/package';
        },
      } as never,
      {
        requirePackageAccess: async (_tenant: string, _id: string, manager?: unknown) => {
          if (manager) expect((manager as { queryRunner?: unknown }).queryRunner).toBeDefined();
          return listing;
        },
      } as never,
    );
    const ticket = await service.createTicket(buyer, listing.id);
    await expect(service.redeemTicket('00000000-0000-4000-8000-000000000003', ticket.token)).rejects.toThrow('Invalid download ticket');
    await expect(service.redeemTicket(buyer, ticket.token)).rejects.toThrow('Owned signing failure');
    expect((await dataSource.getRepository(MarketplaceDownloadTicketEntity).findOneByOrFail({ id: ticket.ticketId })).consumedAt).toBeNull();
    fails = false;
    expect((await service.redeemTicket(buyer, ticket.token)).digest).toBe(listing.digest);
    await expect(service.redeemTicket(buyer, ticket.token)).rejects.toThrow('expired or already used');
  });
});
