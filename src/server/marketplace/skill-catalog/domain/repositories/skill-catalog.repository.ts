import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';

export abstract class SkillCatalogRepository {
  abstract findByRef(ref: string): Promise<SkillCatalogEntryEntity | null>;
  abstract search(query: string, limit: number, source?: string): Promise<SkillCatalogEntryEntity[]>;
  abstract countPublishedByPublisherId(publisherId: string): Promise<number>;
  abstract save(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity>;
  abstract upsertByRef(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity>;
  abstract incrementDownloadCount(id: string): Promise<void>;
}
