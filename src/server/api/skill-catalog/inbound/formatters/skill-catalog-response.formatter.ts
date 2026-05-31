import type { SkillCatalogEntryEntity } from '../../domain/entities/skill-catalog-entry.entity';

export function toSkillCatalogListingOutput(entry: SkillCatalogEntryEntity) {
  return {
    id: entry.id,
    ref: entry.ref,
    name: entry.name,
    description: entry.description ?? '',
    source: entry.source,
    version: entry.version ?? null,
    publisherId: entry.publisherId ?? null,
    price: entry.price ?? 0,
    currency: entry.currency ?? 'USD',
    status: entry.status ?? 'published',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    downloadCount: entry.downloadCount ?? 0,
  };
}

export function toSkillCatalogDownloadOutput(entry: SkillCatalogEntryEntity) {
  return {
    ...toSkillCatalogListingOutput(entry),
    artifact: {
      files: entry.files,
      scripts: entry.scripts,
    },
  };
}
