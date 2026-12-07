import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { DataSource } from 'typeorm';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceListingVersionEntity,
  MarketplacePackageSubmissionEntity,
} from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplaceService } from '@/server/marketplace/marketplace/domain/services/marketplace.service';
import { MarketplacePackageDeliveryService } from '@/server/marketplace/marketplace/domain/services/marketplace-package-delivery.service';
import { MarketplaceToolValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-tool-validator.service';

for (const type of ['tool', 'toolPack'] as const)
  it(`${type} submission rejects divergent manifest identity and preserves versioned artifacts`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity, MarketplacePackageSubmissionEntity],
    }).initialize();
    const objects = new Map<string, Uint8Array>();
    const promoted: string[] = [];
    const storage = {
      createUploadUrl: async (key: string) => key,
      readObject: async (key: string) => objects.get(key)!,
      sha256: async (key: string) => ({ digest: createHash('sha256').update(objects.get(key)!).digest('hex'), size: objects.get(key)!.length, etag: 'qa' }),
      promote: async (from: string, to: string) => {
        objects.set(to, objects.get(from)!);
        promoted.push(to);
      },
    };
    const marketplace = new MarketplaceService(db, {} as never);
    const service = new MarketplacePackageDeliveryService(db, storage as never, marketplace, {} as never, new MarketplaceToolValidatorService());
    const ref = `${type.toLowerCase()}:qa/version`;
    const sellerTenantId = randomUUID();
    const submit = async (version: string, manifestVersion = version, manifestRef = ref, content = '{}') => {
      const tool = {
        schemaVersion: 1,
        type: 'tool',
        ref: type === 'tool' ? manifestRef : 'tool:qa/child',
        name: 'QA echo',
        runtimeName: 'qa_echo',
        description: 'Version test',
        version: type === 'tool' ? manifestVersion : '0.3.0',
        inputSchema: { type: 'object' },
        executor: { type: 'script', runtime: 'typescript', entrypoint: 'index.ts', files: { 'index.ts': `console.log(${JSON.stringify(content)})` } },
      };
      const artifact =
        type === 'tool'
          ? tool
          : { schemaVersion: 1, type, ref: manifestRef, name: 'QA pack', description: 'Version test', version: manifestVersion, tools: [tool] };
      const zip = new JSZip();
      zip.file(type === 'tool' ? 'tool.json' : 'tool-pack.json', JSON.stringify({ artifact }), { date: new Date(0) });
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const digest = createHash('sha256').update(bytes).digest('hex');
      const result = await service.createSubmission({
        sellerTenantId,
        actorId: 'qa',
        idempotencyKey: `${ref}:${version}:${digest}`,
        artifactRef: ref,
        version,
        digest,
        artifactType: type,
        pluginMetadata: { artifactType: type, redistributionAttested: true },
        priceMinor: 100,
        currency: 'USD',
        licenseCode: 'MIT',
      });
      objects.set(result.submission.temporaryObjectKey, bytes);
      return service.confirmUpload(result.submission.id, sellerTenantId);
    };
    try {
      const mismatch = await submit('1.0.0', '9.0.0');
      expect(mismatch.status).toBe('rejected');
      expect(mismatch.error).toContain('version');
      const wrongRef = await submit('1.0.0', '1.0.0', 'tool:other/identity');
      expect(wrongRef.status).toBe('rejected');
      expect(wrongRef.error).toContain('ref');
      expect(promoted).toHaveLength(0);
      const first = await submit('1.0.0');
      expect(first.status).toBe('awaiting_moderation');
      const original = objects.get(first.immutableObjectKey!)!.slice();
      expect((await submit('1.0.0')).id).toBe(first.id);
      const next = await submit('1.0.1', '1.0.1', ref, '{"changed":true}');
      expect(next.status).toBe('awaiting_moderation');
      expect(next.immutableObjectKey).not.toBe(first.immutableObjectKey);
      expect(objects.get(first.immutableObjectKey!)).toEqual(original);
      const listingInput = {
        artifactRef: ref,
        version: first.version,
        sellerTenantId,
        digest: first.declaredDigest,
        priceMinor: 100,
        currency: 'USD',
        licenseCode: 'MIT',
        artifactType: type,
      };
      await marketplace.createListing(listingInput);
      await expect(marketplace.createListing({ ...listingInput, digest: next.declaredDigest })).rejects.toThrow('immutable');
      await marketplace.createListing({ ...listingInput, version: next.version, digest: next.declaredDigest });
      expect(await db.getRepository(MarketplaceListingVersionEntity).count()).toBe(2);
    } finally {
      await db.destroy();
    }
  });
