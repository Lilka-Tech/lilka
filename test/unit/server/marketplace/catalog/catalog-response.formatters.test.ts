import { describe, expect, it } from 'bun:test';
import type { AgencyCatalogEntryEntity } from '@server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import {
  toAgencyCatalogDownloadOutput,
  toAgencyCatalogListingOutput,
  toBrowseAgencyCatalogOutput,
} from '@server/marketplace/agency-catalog/inbound/formatters/agency-catalog-response.formatter';
import type { SkillCatalogEntryEntity } from '@server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import {
  toSkillCatalogDownloadOutput,
  toSkillCatalogListingOutput,
} from '@server/marketplace/skill-catalog/inbound/formatters/skill-catalog-response.formatter';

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

describe('catalog response formatters', () => {
  it('keeps agency artifacts out of listing and browse outputs', () => {
    const entry = agency();

    expect(toAgencyCatalogListingOutput(entry)).toEqual({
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

    const browseOutput = toBrowseAgencyCatalogOutput([entry], 1, 2);
    expect(browseOutput).toMatchObject({ total: 1, page: 2 });
    expect('artifact' in browseOutput.entries[0]!).toBe(false);
    expect('packageJson' in browseOutput.entries[0]!).toBe(false);
  });

  it('includes agency artifacts only in download outputs', () => {
    expect(toAgencyCatalogDownloadOutput(agency()).artifact).toEqual({
      packageJson: { files: [{ path: 'agency.ts', content: 'export {}' }] },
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
    expect(toSkillCatalogDownloadOutput(skill()).artifact).toEqual({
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
});
