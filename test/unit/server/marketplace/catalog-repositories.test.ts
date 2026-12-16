import { describe, expect, it, mock } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { TypeOrmAgencyCatalogRepository } from '@server/marketplace/agency-catalog/outbound/adapters/typeorm-agency-catalog.repository';
import { TypeOrmSkillCatalogRepository } from '@server/marketplace/skill-catalog/outbound/adapters/typeorm-skill-catalog.repository';
import { ILike } from 'typeorm';
import { TypeOrmCatalogPublishingRepository } from '@/server/marketplace/catalog-publishing/outbound/adapters/typeorm-catalog-publishing.repository';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

function withTransaction<T extends Record<string, unknown>>(repo: T): T {
  return {
    ...repo,
    manager: {
      transaction: mock(async (callback) =>
        callback({
          getRepository: () => repo,
        }),
      ),
    },
  } as T;
}

describe('TypeORM catalog repositories', () => {
  it('browses published agencies with deterministic newest-first ordering', async () => {
    const repo = {
      find: mock(async () => []),
      count: mock(async () => 0),
    };
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    await catalog.browse({ type: 'agency', page: 2, limit: 10 });

    expect(repo.find).toHaveBeenCalledWith({
      where: { status: 'published', type: 'agency' },
      order: { publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' },
      skip: 10,
      take: 10,
    });
    expect(repo.count).toHaveBeenCalledWith({ where: { status: 'published', type: 'agency' } });
  });

  it('searches cached skills with deterministic popularity ordering', async () => {
    const repo = {
      find: mock(async () => []),
    };
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await catalog.search('   ', 20);

    expect(repo.find).toHaveBeenCalledWith({
      where: { status: 'published' },
      order: { downloadCount: 'DESC', publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' },
      take: 20,
    });
  });

  it('searches matching published skills with deterministic popularity ordering', async () => {
    const repo = {
      find: mock(async () => []),
    };
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await catalog.search('agent', 20);

    expect(repo.find).toHaveBeenCalledWith({
      where: [
        { name: ILike('%agent%'), status: 'published' },
        { description: ILike('%agent%'), status: 'published' },
      ],
      order: { downloadCount: 'DESC', publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' },
      take: 20,
    });
  });

  it('counts published agencies by publisher', async () => {
    const repo = { count: mock(async () => 2) };
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    expect(await catalog.countPublishedByPublisherId('seller-1')).toBe(2);
    expect(repo.count).toHaveBeenCalledWith({ where: { publisherId: 'seller-1', status: 'published' } });
  });

  it('counts published skills by publisher', async () => {
    const repo = { count: mock(async () => 3) };
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    expect(await catalog.countPublishedByPublisherId('seller-1')).toBe(3);
    expect(repo.count).toHaveBeenCalledWith({ where: { publisherId: 'seller-1', status: 'published' } });
  });

  it('rejects overwriting a published agency package artifact inside persistence', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'entry-1',
        status: 'published',
        packageJson: { files: [{ path: 'a.ts', content: 'old' }] },
      })),
      save: mock(async () => ({})),
    });
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    await expect(
      catalog.save({
        ref: 'agency:publisher-1/existing',
        packageJson: { files: [{ path: 'a.ts', content: 'new' }] },
      }),
    ).rejects.toThrow('Published package artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { ref: 'agency:publisher-1/existing' } });
  });

  it('rejects overwriting a published agency package artifact by id', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'entry-1',
        ref: 'agency:publisher-1/existing',
        status: 'published',
        packageJson: { files: [{ path: 'a.ts', content: 'old' }] },
      })),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    await expect(
      catalog.save({
        id: 'entry-1',
        packageJson: { files: [{ path: 'a.ts', content: 'new' }] },
      }),
    ).rejects.toThrow('Published package artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'entry-1' } });
  });

  it('checks agency package immutability by id when id and ref are both present', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'entry-1',
        ref: 'agency:publisher-1/existing',
        status: 'published',
        packageJson: { files: [{ path: 'a.ts', content: 'old' }] },
      })),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    await expect(
      catalog.save({
        id: 'entry-1',
        ref: 'agency:publisher-1/new-ref',
        packageJson: { files: [{ path: 'a.ts', content: 'new' }] },
      }),
    ).rejects.toThrow('Published package artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'entry-1' } });
  });

  it('falls back to agency ref lock when supplied id is missing', async () => {
    const repo = withTransaction({
      findOne: mock(async ({ where }: any) => {
        if (where.id) return null;
        return {
          id: 'entry-1',
          ref: 'agency:publisher-1/existing',
          status: 'published',
          packageJson: { files: [{ path: 'a.ts', content: 'old' }] },
        };
      }),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmAgencyCatalogRepository(repo as any);

    await expect(
      catalog.save({
        id: 'stale-entry-id',
        ref: 'agency:publisher-1/existing',
        packageJson: { files: [{ path: 'a.ts', content: 'new' }] },
      }),
    ).rejects.toThrow('Published package artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenNthCalledWith(1, { where: { id: 'stale-entry-id' } });
    expect(repo.findOne).toHaveBeenNthCalledWith(2, { where: { ref: 'agency:publisher-1/existing' } });
  });

  it('rejects overwriting published skill files inside persistence', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'skill-1',
        status: 'published',
        files: [{ path: 'skill.md', content: 'old' }],
        scripts: [],
      })),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await expect(
      catalog.upsertByRef({
        ref: 'lilka-published:publisher-1/existing',
        files: [{ path: 'skill.md', content: 'new' }],
        scripts: [],
      }),
    ).rejects.toThrow('Published skill artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { ref: 'lilka-published:publisher-1/existing' } });
  });

  it('rejects overwriting published skill files through save by id', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'skill-1',
        status: 'published',
        files: [{ path: 'skill.md', content: 'old' }],
        scripts: [],
      })),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await expect(
      catalog.save({
        id: 'skill-1',
        files: [{ path: 'skill.md', content: 'new' }],
      }),
    ).rejects.toThrow('Published skill artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'skill-1' } });
  });

  it('checks skill artifact immutability by id when id and ref are both present', async () => {
    const repo = withTransaction({
      findOne: mock(async () => ({
        id: 'skill-1',
        ref: 'lilka-published:publisher-1/existing',
        status: 'published',
        files: [{ path: 'skill.md', content: 'old' }],
        scripts: [],
      })),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await expect(
      catalog.upsertByRef({
        id: 'skill-1',
        ref: 'lilka-published:publisher-1/new-ref',
        files: [{ path: 'skill.md', content: 'new' }],
        scripts: [],
      }),
    ).rejects.toThrow('Published skill artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'skill-1' } });
  });

  it('falls back to skill ref lock when supplied id is missing', async () => {
    const repo = withTransaction({
      findOne: mock(async ({ where }: any) => {
        if (where.id) return null;
        return {
          id: 'skill-1',
          ref: 'lilka-published:publisher-1/existing',
          status: 'published',
          files: [{ path: 'skill.md', content: 'old' }],
          scripts: [],
        };
      }),
      save: mock(async () => ({})),
      create: mock((entry) => entry),
    });
    const catalog = new TypeOrmSkillCatalogRepository(repo as any);

    await expect(
      catalog.upsertByRef({
        id: 'stale-skill-id',
        ref: 'lilka-published:publisher-1/existing',
        files: [{ path: 'skill.md', content: 'new' }],
        scripts: [],
      }),
    ).rejects.toThrow('Published skill artifact is immutable');

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).toHaveBeenNthCalledWith(1, { where: { id: 'stale-skill-id' } });
    expect(repo.findOne).toHaveBeenNthCalledWith(2, { where: { ref: 'lilka-published:publisher-1/existing' } });
  });
});

describe('TypeOrmCatalogPublishingRepository', () => {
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
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, createPinoLoggerMock() as any);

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
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, createPinoLoggerMock() as any);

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
    const repo = new TypeOrmCatalogPublishingRepository(artifactRepo as any, entitlementRepo as any, createPinoLoggerMock() as any);

    await repo.grantEntitlement('ref-1', 'user-1');
    expect(saveCount).toBe(0);
  });
});
