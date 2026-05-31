import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';

export abstract class AgencyCatalogRepository {
  abstract findById(id: string): Promise<AgencyCatalogEntryEntity | null>;
  abstract findByRef(ref: string): Promise<AgencyCatalogEntryEntity | null>;
  abstract findByPublisherId(publisherId: string): Promise<AgencyCatalogEntryEntity[]>;
  abstract browse(filter: { type?: string; page: number; limit: number }): Promise<{ entries: AgencyCatalogEntryEntity[]; total: number }>;
  abstract countPublishedByPublisherId(publisherId: string): Promise<number>;
  abstract save(entry: Partial<AgencyCatalogEntryEntity>): Promise<AgencyCatalogEntryEntity>;
  abstract delete(id: string): Promise<void>;
  abstract incrementDownloadCount(id: string): Promise<void>;
}
