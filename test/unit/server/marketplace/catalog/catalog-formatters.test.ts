import { describe, expect, it } from 'bun:test';
import {
  toAgencyCatalogDownloadOutput,
  toAgencyCatalogListingOutput,
} from '@server/marketplace/agency-catalog/inbound/formatters/agency-catalog-response.formatter';
import { toPublishAgencyCommand } from '@server/marketplace/agency-catalog/inbound/mappers/agency-catalog-command.mapper';
import {
  toSkillCatalogDownloadOutput,
  toSkillCatalogListingOutput,
} from '@server/marketplace/skill-catalog/inbound/formatters/skill-catalog-response.formatter';
import { toPublishSkillCommand } from '@server/marketplace/skill-catalog/inbound/mappers/skill-catalog-command.mapper';

describe('catalog inbound formatters and mappers', () => {
  it('formats agency listings without package artifacts', () => {
    const listing = toAgencyCatalogListingOutput({
      id: 'agency-id',
      ref: 'agency:publisher/reviewer',
      name: 'Reviewer',
      description: 'Reviews code',
      type: 'agency',
      packageJson: { files: [{ path: 'agency.ts', content: 'secret' }] },
      version: '1.0.0',
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: ['review'],
      downloadCount: 2,
    } as any);

    expect(listing).toEqual({
      id: 'agency-id',
      ref: 'agency:publisher/reviewer',
      name: 'Reviewer',
      description: 'Reviews code',
      type: 'agency',
      version: '1.0.0',
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: ['review'],
      downloadCount: 2,
    });
    expect('packageJson' in listing).toBe(false);
  });

  it('formats agency downloads with artifact payloads', () => {
    const output = toAgencyCatalogDownloadOutput({
      id: 'agency-id',
      ref: 'agency:publisher/reviewer',
      name: 'Reviewer',
      description: 'Reviews code',
      type: 'agency',
      packageJson: { files: [{ path: 'agency.ts', content: 'source' }] },
      version: null,
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: [],
      downloadCount: 0,
    } as any);

    expect(output.artifact.packageJson).toEqual({ files: [{ path: 'agency.ts', content: 'source' }] });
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

  it('formats skill listings without files or scripts', () => {
    const listing = toSkillCatalogListingOutput({
      id: 'skill-id',
      ref: 'lilka-published:publisher/reviewer',
      name: 'Reviewer',
      description: 'Reviews code',
      source: 'lilka-published',
      files: [{ path: 'SKILL.md', content: 'secret' }],
      scripts: [{ name: 'check' }],
      version: '1.0.0',
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: ['review'],
      downloadCount: 3,
    } as any);

    expect('files' in listing).toBe(false);
    expect('scripts' in listing).toBe(false);
    expect(listing.ref).toBe('lilka-published:publisher/reviewer');
  });

  it('formats skill downloads with artifact files and scripts', () => {
    const output = toSkillCatalogDownloadOutput({
      id: 'skill-id',
      ref: 'lilka-published:publisher/reviewer',
      name: 'Reviewer',
      description: 'Reviews code',
      source: 'lilka-published',
      files: [{ path: 'SKILL.md', content: 'Use this skill.' }],
      scripts: [{ name: 'check' }],
      version: null,
      publisherId: 'publisher',
      price: 0,
      currency: 'USD',
      status: 'published',
      tags: [],
      downloadCount: 0,
    } as any);

    expect(output.artifact.files).toEqual([{ path: 'SKILL.md', content: 'Use this skill.' }]);
    expect(output.artifact.scripts).toEqual([{ name: 'check' }]);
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
