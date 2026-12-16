import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import type { AgencyCatalogEntryEntity } from '@server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import { DownloadAgencyUseCase } from '@server/marketplace/agency-catalog/domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from '@server/marketplace/agency-catalog/domain/use-cases/publish-agency.use-case';
import { BrowseAgencyCatalogOutputSchema } from '@server/marketplace/agency-catalog/inbound/dtos/agency-catalog.dto';
import type { SkillCatalogEntryEntity } from '@server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import { DownloadSkillUseCase } from '@server/marketplace/skill-catalog/domain/use-cases/download-skill.use-case';
import { PublishSkillUseCase } from '@server/marketplace/skill-catalog/domain/use-cases/publish-skill.use-case';
import { SkillCatalogListingOutputSchema } from '@server/marketplace/skill-catalog/inbound/dtos/skill-catalog.dto';
import { ExternalCatalogHttpAdapter } from '@/server/marketplace/catalog-publishing/outbound/adapters/external-catalog-http.adapter';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

function agency(overrides: Partial<AgencyCatalogEntryEntity> = {}): AgencyCatalogEntryEntity {
  return {
    id: 'agency-id',
    ref: 'agency:publisher/thing',
    name: 'Thing',
    description: 'Useful thing',
    type: 'agency',
    packageJson: { files: [{ path: 'agency.ts', content: 'export {}' }] },
    version: '1.0.0',
    publisherId: 'publisher',
    price: 0,
    currency: 'USD',
    status: 'published',
    tags: [],
    downloadCount: 0,
    publishedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as AgencyCatalogEntryEntity;
}

function skill(overrides: Partial<SkillCatalogEntryEntity> = {}): SkillCatalogEntryEntity {
  return {
    id: 'skill-id',
    ref: 'lilka-published:publisher/skill',
    name: 'Skill',
    description: 'Useful skill',
    source: 'lilka-published',
    files: [{ path: 'SKILL.md', content: 'Use this skill.' }],
    scripts: [],
    version: '1.0.0',
    publisherId: 'publisher',
    price: 0,
    currency: 'USD',
    status: 'published',
    tags: [],
    downloadCount: 0,
    publishedAt: new Date(),
    lastIndexedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as SkillCatalogEntryEntity;
}

function createCatalogPublishingMock(overrides: Record<string, unknown> = {}) {
  return {
    findArtifactById: mock(async () => null),
    findArtifactByRefAndVersion: mock(async () => null),
    saveArtifact: mock(async () => ({ id: 'artifact-1' })),
    grantEntitlement: mock(async () => undefined),
    hasEntitlement: mock(async () => false),
    ...overrides,
  };
}

describe('catalog listing and artifact download contracts', () => {
  it('keeps package artifacts out of agency browse listings', () => {
    const output = BrowseAgencyCatalogOutputSchema.parse({
      entries: [
        {
          id: 'agency-id',
          ref: 'agency:publisher/thing',
          name: 'Thing',
          description: 'Useful thing',
          type: 'agency',
          version: '1.0.0',
          publisherId: 'publisher',
          price: 0,
          currency: 'USD',
          status: 'published',
          tags: [],
          downloadCount: 0,
        },
      ],
      total: 1,
      page: 1,
    });

    expect('packageJson' in output.entries[0]!).toBe(false);
  });

  it('keeps skill files out of skill search listings', () => {
    const output = SkillCatalogListingOutputSchema.parse({
      id: 'skill-id',
      ref: 'lilka-published:publisher/skill',
      name: 'Skill',
      description: 'Useful skill',
      source: 'lilka-published',
      version: '1.0.0',
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: [],
      downloadCount: 0,
    });

    expect('files' in output).toBe(false);
    expect('scripts' in output).toBe(false);
  });

  it('denies paid agency artifacts to users without entitlement', async () => {
    const repository = {
      findById: async () => agency({ price: 10 }),
      incrementDownloadCount: async () => {
        throw new Error('should not increment denied downloads');
      },
    };
    const catalogPublishing = createCatalogPublishingMock({ hasEntitlement: async () => false });
    const useCase = new DownloadAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    await expect(useCase.execute('agency-id', 'other-user')).rejects.toThrow(ForbiddenException);
  });

  it('allows owners to download their paid unpublished agency artifacts', async () => {
    let incremented = false;
    const repository = {
      findById: async () => agency({ price: 10, status: 'draft' }),
      incrementDownloadCount: async () => {
        incremented = true;
      },
    };
    const catalogPublishing = createCatalogPublishingMock({ hasEntitlement: async () => false });
    const useCase = new DownloadAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    await expect(useCase.execute('agency-id', 'publisher')).resolves.toMatchObject({ id: 'agency-id' });
    expect(incremented).toBe(true);
  });

  it('denies paid cached skill artifacts to users without entitlement', async () => {
    const repository = {
      findByRef: async () => skill({ price: 10 }),
      incrementDownloadCount: async () => {
        throw new Error('should not increment denied downloads');
      },
    };
    const catalogPublishing = createCatalogPublishingMock({ hasEntitlement: async () => false });
    const useCase = new DownloadSkillUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any, []);

    await expect(useCase.execute('lilka-published:publisher/skill', 'other-user')).rejects.toThrow(ForbiddenException);
  });
});

describe('published catalog artifact immutability', () => {
  it('rejects changing an already published agency package artifact', async () => {
    const repository = {
      findByRef: mock(async () => ({
        id: 'entry-1',
        status: 'published',
        packageJson: { name: 'Existing', files: [{ path: 'a.ts', content: 'old' }] },
      })),
      save: mock(async () => ({})),
    };
    const catalogPublishing = createCatalogPublishingMock();
    const useCase = new PublishAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    await expect(
      useCase.execute('publisher-1', {
        name: 'Existing',
        description: 'Existing agency',
        type: 'agency',
        packageJson: { name: 'Existing', files: [{ path: 'a.ts', content: 'new' }] },
        price: 0,
        currency: 'USD',
        tags: [],
      }),
    ).rejects.toThrow('Published package artifact is immutable');

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('allows republishing an agency when the package artifact is unchanged', async () => {
    const packageJson = { files: [{ content: 'same', path: 'a.ts' }], name: 'Existing' };
    const repository = {
      findByRef: mock(async () => ({
        id: 'entry-1',
        status: 'published',
        packageJson: { name: 'Existing', files: [{ path: 'a.ts', content: 'same' }] },
      })),
      save: mock(async (entry) => ({ id: 'entry-1', ...entry })),
    };
    const catalogPublishing = createCatalogPublishingMock();
    const useCase = new PublishAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    const result = await useCase.execute('publisher-1', {
      name: 'Existing',
      description: 'Existing agency',
      type: 'agency',
      packageJson,
      price: 0,
      currency: 'USD',
      tags: [],
    });

    expect(result.packageJson).toBe(packageJson);
    expect(catalogPublishing.saveArtifact).toHaveBeenCalledWith({
      ref: 'agency:publisher-1/existing',
      kind: 'agency',
      version: null,
      publisherId: 'publisher-1',
      payload: packageJson,
    });
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ artifactId: 'artifact-1' }));
    expect(catalogPublishing.grantEntitlement).toHaveBeenCalledWith('agency:publisher-1/existing', 'publisher-1', 'owner');
  });

  it('rejects changing already published skill files', async () => {
    const repository = {
      findByRef: mock(async () => ({
        id: 'skill-1',
        status: 'published',
        files: [{ path: 'skill.md', content: 'old' }],
        scripts: [],
      })),
      upsertByRef: mock(async () => ({})),
    };
    const catalogPublishing = createCatalogPublishingMock();
    const useCase = new PublishSkillUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    await expect(
      useCase.execute('publisher-1', {
        name: 'Existing',
        description: 'Existing skill',
        files: [{ path: 'skill.md', content: 'new' }],
        scripts: [],
        price: 0,
        currency: 'USD',
        tags: [],
      }),
    ).rejects.toThrow('Published skill artifact is immutable');

    expect(repository.upsertByRef).not.toHaveBeenCalled();
  });

  it('publishes a new skill with deterministic ref and indexed metadata', async () => {
    const repository = {
      findByRef: mock(async () => null),
      upsertByRef: mock(async (entry) => ({ id: 'skill-1', ...entry })),
    };
    const catalogPublishing = createCatalogPublishingMock();
    const useCase = new PublishSkillUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    const result = await useCase.execute('publisher-1', {
      name: 'Review Helper',
      description: 'Reviews code',
      files: [{ path: 'SKILL.md', content: 'Use this skill' }],
      scripts: [{ name: 'check', description: 'Run checks', args: { strict: 'true' } }],
      version: '1.2.3',
      price: 9,
      currency: 'USD',
      tags: ['review'],
    });

    expect(repository.findByRef).toHaveBeenCalledWith('lilka-published:publisher-1/review-helper');
    expect(repository.upsertByRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: 'lilka-published:publisher-1/review-helper',
        name: 'Review Helper',
        source: 'lilka-published',
        status: 'published',
        publisherId: 'publisher-1',
        artifactId: 'artifact-1',
        version: '1.2.3',
        price: 9,
        currency: 'USD',
        tags: ['review'],
      }),
    );
    expect(result.id).toBe('skill-1');
    expect(result.publishedAt).toBeInstanceOf(Date);
    expect(result.lastIndexedAt).toBeInstanceOf(Date);
    expect(catalogPublishing.saveArtifact).toHaveBeenCalledWith({
      ref: 'lilka-published:publisher-1/review-helper',
      kind: 'skill',
      version: '1.2.3',
      publisherId: 'publisher-1',
      payload: {
        files: [{ path: 'SKILL.md', content: 'Use this skill' }],
        scripts: [{ name: 'check', description: 'Run checks', args: { strict: 'true' } }],
      },
    });
    expect(catalogPublishing.grantEntitlement).toHaveBeenCalledWith('lilka-published:publisher-1/review-helper', 'publisher-1', 'owner');
  });

  it('downloads an entitled paid agency artifact from artifact storage', async () => {
    const repository = {
      findById: mock(async () => ({
        id: 'entry-1',
        ref: 'agency:publisher-1/paid',
        status: 'published',
        publisherId: 'publisher-1',
        price: 20,
        version: '1.0.0',
        artifactId: 'artifact-1',
        packageJson: { legacy: true },
      })),
      incrementDownloadCount: mock(async () => undefined),
    };
    const catalogPublishing = createCatalogPublishingMock({
      hasEntitlement: mock(async () => true),
      findArtifactById: mock(async () => ({ payload: { files: [{ path: 'a.ts', content: 'artifact' }] } })),
    });
    const useCase = new DownloadAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    const result = await useCase.execute('entry-1', 'buyer-1');

    expect(result.packageJson).toEqual({ files: [{ path: 'a.ts', content: 'artifact' }] });
    expect(catalogPublishing.hasEntitlement).toHaveBeenCalledWith('agency:publisher-1/paid', 'buyer-1');
    expect(repository.incrementDownloadCount).toHaveBeenCalledWith('entry-1');
  });

  it('denies a paid agency artifact without entitlement', async () => {
    const repository = {
      findById: mock(async () => ({
        id: 'entry-1',
        ref: 'agency:publisher-1/paid',
        status: 'published',
        publisherId: 'publisher-1',
        price: 20,
        version: '1.0.0',
        artifactId: 'artifact-1',
        packageJson: { legacy: true },
      })),
      incrementDownloadCount: mock(async () => undefined),
    };
    const catalogPublishing = createCatalogPublishingMock({
      hasEntitlement: mock(async () => false),
      findArtifactById: mock(async () => ({ payload: {} })),
    });
    const useCase = new DownloadAgencyUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any);

    await expect(useCase.execute('entry-1', 'buyer-1')).rejects.toThrow('Purchase required');
    expect(catalogPublishing.findArtifactById).not.toHaveBeenCalled();
    expect(repository.incrementDownloadCount).not.toHaveBeenCalled();
  });

  it('downloads an entitled paid skill artifact from artifact storage', async () => {
    const repository = {
      findByRef: mock(async () => ({
        id: 'skill-1',
        ref: 'lilka-published:publisher-1/paid-skill',
        status: 'published',
        publisherId: 'publisher-1',
        price: 20,
        version: '1.0.0',
        artifactId: 'artifact-1',
        files: [{ path: 'legacy.md', content: 'legacy' }],
        scripts: [],
      })),
      incrementDownloadCount: mock(async () => undefined),
    };
    const catalogPublishing = createCatalogPublishingMock({
      hasEntitlement: mock(async () => true),
      findArtifactById: mock(async () => ({ payload: { files: [{ path: 'SKILL.md', content: 'artifact' }], scripts: [{ name: 'run' }] } })),
    });
    const useCase = new DownloadSkillUseCase(createPinoLoggerMock() as any, repository as any, catalogPublishing as any, []);

    const result = await useCase.execute('lilka-published:publisher-1/paid-skill', 'buyer-1');

    expect(result.files).toEqual([{ path: 'SKILL.md', content: 'artifact' }]);
    expect(result.scripts).toEqual([{ name: 'run' }]);
    expect(catalogPublishing.hasEntitlement).toHaveBeenCalledWith('lilka-published:publisher-1/paid-skill', 'buyer-1');
  });
});

describe('ExternalCatalogHttpAdapter', () => {
  it('returns JSON for successful responses with shared timeout and headers', async () => {
    const httpPort = {
      get: mock(async () => [{ statusCode: 200, headers: {}, body: { ok: true } }, null]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    const result = await client.getJson('https://catalog.example/search', { q: 'theme' });

    expect(result).toEqual({ ok: true });
    expect(httpPort.get).toHaveBeenCalledWith({
      url: 'https://catalog.example/search',
      query: { q: 'theme' },
      timeout: 5000,
      failureLogLevel: 'debug',
      responseType: 'json',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Lilka-Catalog/1.0',
      },
    });
  });

  it('returns null for timeout or transport errors', async () => {
    const httpPort = {
      get: mock(async () => [null, new Error('timeout')]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });

  it('returns null for non-2xx responses', async () => {
    const httpPort = {
      get: mock(async () => [{ statusCode: 500, headers: {}, body: { error: 'bad' } }, null]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });

  it('returns null for invalid JSON reported by the shared HttpPort', async () => {
    const httpPort = {
      get: mock(async () => [null, new Error('Invalid JSON response body')]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });
});
