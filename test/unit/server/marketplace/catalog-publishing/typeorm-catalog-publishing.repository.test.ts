import { describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { TypeOrmCatalogPublishingRepository } from '@/server/marketplace/catalog-publishing/outbound/adapters/typeorm-catalog-publishing.repository';

describe('TypeOrmCatalogPublishingRepository', () => {
  const loggerMock = { info: () => {}, debug: () => {} };

  it('returns existing artifact when payload is unchanged', async () => {
    const existing = {
      id: 'artifact-1',
      artifactKey: 'ref-1@unversioned',
      ref: 'ref-1',
      kind: 'skill',
      version: null,
      publisherId: 'pub-1',
      payload: { files: [] },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const artifactRepo = {
      findOne: async () => existing,
      save: async () => {
        throw new Error('should not save');
      },
      create: () => existing,
    };
    const entitlementRepo = { findOne: async () => null, save: async () => undefined, count: async () => 0 };
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, loggerMock as any);

    const result = await repo.saveArtifact({
      ref: 'ref-1',
      kind: 'skill',
      version: null,
      publisherId: 'pub-1',
      payload: { files: [] },
    });

    expect(result).toBe(existing);
  });

  it('throws when published artifact payload changes', async () => {
    const existing = {
      id: 'artifact-1',
      artifactKey: 'ref-1@unversioned',
      payload: { files: [{ path: 'a', content: 'old' }] },
    };
    const artifactRepo = {
      findOne: async () => existing,
      save: async () => existing,
      create: () => existing,
    };
    const entitlementRepo = { findOne: async () => null, save: async () => undefined, count: async () => 0 };
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, loggerMock as any);

    await expect(
      repo.saveArtifact({
        ref: 'ref-1',
        kind: 'skill',
        version: null,
        publisherId: 'pub-1',
        payload: { files: [{ path: 'a', content: 'new' }] },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('grants entitlement only once', async () => {
    let saveCount = 0;
    const entitlementRepo = {
      findOne: async () => ({ id: 'ent-1' }),
      save: async () => {
        saveCount += 1;
      },
      count: async () => 1,
    };
    const artifactRepo = { findOne: async () => null, save: async (v: unknown) => v, create: (v: unknown) => v };
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, loggerMock as any);

    await repo.grantEntitlement('ref-1', 'user-1');
    expect(saveCount).toBe(0);
  });
});
