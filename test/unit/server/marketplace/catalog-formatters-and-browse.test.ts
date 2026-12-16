import { describe, expect, it, mock } from 'bun:test';
import type { AgencyCatalogEntryEntity } from '@server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import {
  toAgencyCatalogDownloadOutput,
  toAgencyCatalogListingOutput,
  toBrowseAgencyCatalogOutput,
} from '@server/marketplace/agency-catalog/inbound/formatters/agency-catalog-response.formatter';
import { toPublishAgencyCommand } from '@server/marketplace/agency-catalog/inbound/mappers/agency-catalog-command.mapper';
import type { SkillCatalogEntryEntity } from '@server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import {
  toSkillCatalogDownloadOutput,
  toSkillCatalogListingOutput,
} from '@server/marketplace/skill-catalog/inbound/formatters/skill-catalog-response.formatter';
import { toPublishSkillCommand } from '@server/marketplace/skill-catalog/inbound/mappers/skill-catalog-command.mapper';
import { BrowseAppearanceCatalogUseCase } from '@/server/marketplace/appearance/domain/use-cases/browse-appearance-catalog.use-case';
import { SearchSkillCatalogUseCase } from '@/server/marketplace/skill-catalog/domain/use-cases/search-skill-catalog.use-case';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

function agency(overrides: Partial<AgencyCatalogEntryEntity> = {}): AgencyCatalogEntryEntity {
  return {
    id: 'agency-id',
    ref: 'agency:publisher/thing',
    name: 'Thing',
    description: 'Useful thing',
    type: 'agency',
    packageJson: { files: [{ path: 'agency.ts', content: 'export {}' }] },
    artifactId: 'artifact-id',
    version: '1.0.0',
    publisherId: 'publisher',
    price: 0,
    currency: 'USD',
    status: 'published',
    tags: ['automation'],
    downloadCount: 3,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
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
    scripts: [{ name: 'check', description: 'Check it' }],
    artifactId: 'artifact-id',
    version: '1.0.0',
    publisherId: 'publisher',
    price: 0,
    currency: 'USD',
    status: 'published',
    tags: ['coding'],
    downloadCount: 5,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    lastIndexedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as SkillCatalogEntryEntity;
}

describe('catalog inbound formatters and mappers', () => {
  it('keeps agency artifacts out of listing and browse outputs', () => {
    const entry = agency();

    const listing = toAgencyCatalogListingOutput(entry);
    expect(listing).toEqual({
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
      tags: ['automation'],
      downloadCount: 3,
    });
    expect('packageJson' in listing).toBe(false);

    const browseOutput = toBrowseAgencyCatalogOutput([entry], 1, 2);
    expect(browseOutput).toMatchObject({ total: 1, page: 2 });
    expect('artifact' in browseOutput.entries[0]!).toBe(false);
    expect('packageJson' in browseOutput.entries[0]!).toBe(false);
  });

  it('includes agency artifacts only in download outputs', () => {
    expect(toAgencyCatalogDownloadOutput(agency({ version: null })).artifact).toEqual({
      packageJson: { files: [{ path: 'agency.ts', content: 'export {}' }] },
    });
  });

  it('maps agency publish input to a domain command', () => {
    expect(
      toPublishAgencyCommand({
        type: 'agency',
        name: 'Reviewer',
        description: 'Reviews code',
        packageJson: { files: [] },
        version: '1.2.3',
        price: 5,
        currency: 'USD',
        tags: ['review'],
      }),
    ).toEqual({
      type: 'agency',
      name: 'Reviewer',
      description: 'Reviews code',
      packageJson: { files: [] },
      version: '1.2.3',
      price: 5,
      currency: 'USD',
      tags: ['review'],
    });
  });

  it('keeps skill artifacts out of listing outputs', () => {
    const output = toSkillCatalogListingOutput(skill());

    expect(output).toEqual({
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
      tags: ['coding'],
      downloadCount: 5,
    });
    expect('files' in output).toBe(false);
    expect('scripts' in output).toBe(false);
  });

  it('includes skill artifacts only in download outputs', () => {
    expect(toSkillCatalogDownloadOutput(skill({ version: null })).artifact).toEqual({
      files: [{ path: 'SKILL.md', content: 'Use this skill.' }],
      scripts: [{ name: 'check', description: 'Check it' }],
    });
  });

  it('normalizes nullable skill listing fields', () => {
    expect(
      toSkillCatalogListingOutput(
        skill({
          description: undefined as unknown as string,
          tags: null as unknown as string[],
          price: undefined as unknown as number,
          currency: undefined as unknown as string,
          status: undefined as unknown as string,
          downloadCount: undefined as unknown as number,
        }),
      ),
    ).toEqual({
      id: 'skill-id',
      ref: 'lilka-published:publisher/skill',
      name: 'Skill',
      description: '',
      source: 'lilka-published',
      version: '1.0.0',
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: [],
      downloadCount: 0,
    });
  });

  it('maps skill publish input to a domain command', () => {
    expect(
      toPublishSkillCommand({
        name: 'Reviewer',
        description: 'Reviews code',
        files: [{ path: 'SKILL.md', content: 'Use this skill.' }],
        scripts: [{ name: 'check', description: 'Run checks', args: { strict: 'true' } }],
        version: '1.2.3',
        price: 9,
        currency: 'USD',
        tags: ['review'],
      }),
    ).toEqual({
      name: 'Reviewer',
      description: 'Reviews code',
      files: [{ path: 'SKILL.md', content: 'Use this skill.' }],
      scripts: [{ name: 'check', description: 'Run checks', args: { strict: 'true' } }],
      version: '1.2.3',
      price: 9,
      currency: 'USD',
      tags: ['review'],
    });
  });
});

describe('BrowseAppearanceCatalogUseCase & SearchSkillCatalogUseCase', () => {
  it('returns only commercial appearance listings persisted by the API', async () => {
    const listThemes = mock(async () => [
      {
        id: 'theme-db-id',
        marketplaceId: 'paid-theme',
        name: 'Paid Theme',
        description: 'Commercial theme',
        publisherId: 'seller',
        price: 500,
        currency: 'USD',
        status: 'published',
        tags: ['paid'],
        downloadCount: 2,
        publishedAt: new Date('2026-08-29T00:00:00.000Z'),
      },
    ]);
    const useCase = new BrowseAppearanceCatalogUseCase(createPinoLoggerMock() as never, { listThemes, listIcons: async () => [] } as never);
    const result = await useCase.browseThemes('paid', 10);
    expect(listThemes).toHaveBeenCalledWith('paid', 10);
    expect(result).toHaveLength(1);
    expect(result[0]?.marketplaceId).toBe('paid-theme');
  });

  it('searches only commercial skill listings persisted by the API', async () => {
    const search = mock(async () => [{ ref: 'paid:owner/package', source: 'paid' }]);
    const useCase = new SearchSkillCatalogUseCase(createPinoLoggerMock() as never, { search } as never);
    const result = await useCase.execute('package', 24, 'paid');
    expect(search).toHaveBeenCalledWith('package', 24, 'paid');
    expect(result.map((entry) => entry.ref)).toEqual(['paid:owner/package']);
  });
});
