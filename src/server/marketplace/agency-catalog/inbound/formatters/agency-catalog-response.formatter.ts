import type { AgencyCatalogEntryEntity } from '../../domain/entities/agency-catalog-entry.entity';

export function toAgencyCatalogListingOutput(entry: AgencyCatalogEntryEntity) {
  return {
    id: entry.id,
    ref: entry.ref,
    name: entry.name,
    description: entry.description,
    type: entry.type,
    version: entry.version,
    publisherId: entry.publisherId,
    price: entry.price,
    currency: entry.currency,
    status: entry.status,
    tags: entry.tags,
    downloadCount: entry.downloadCount,
  };
}

export function toAgencyCatalogDownloadOutput(entry: AgencyCatalogEntryEntity) {
  return {
    ...toAgencyCatalogListingOutput(entry),
    artifact: {
      packageJson: entry.packageJson,
    },
  };
}

export function toBrowseAgencyCatalogOutput(entries: AgencyCatalogEntryEntity[], total: number, page: number) {
  return {
    entries: entries.map(toAgencyCatalogListingOutput),
    total,
    page,
  };
}
