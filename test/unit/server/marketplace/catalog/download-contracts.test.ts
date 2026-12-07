import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { AgencyCatalogEntryEntity } from '@server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import { DownloadAgencyUseCase } from '@server/marketplace/agency-catalog/domain/use-cases/download-agency.use-case';
import { BrowseAgencyCatalogOutputSchema } from '@server/marketplace/agency-catalog/inbound/dtos/agency-catalog.dto';
import { SkillCatalogEntryEntity } from '@server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import { DownloadSkillUseCase } from '@server/marketplace/skill-catalog/domain/use-cases/download-skill.use-case';
import { SkillCatalogListingOutputSchema } from '@server/marketplace/skill-catalog/inbound/dtos/skill-catalog.dto';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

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
    findArtifactById: async () => null,
    findArtifactByRefAndVersion: async () => null,
    saveArtifact: async () => ({ id: 'artifact-1' }),
    grantEntitlement: async () => undefined,
    hasEntitlement: async () => false,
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
