import type { PaperEntity, PaperLocale } from '../entities/paper.entity';

export interface ListPapersFilter {
  includeDrafts: boolean;
  locale?: PaperLocale;
  category?: string;
  tag?: string;
}

export type NewPaperRecord = Omit<PaperEntity, 'id' | 'createdAt' | 'updatedAt'>;

export abstract class PaperRepository {
  abstract list(filter: ListPapersFilter): Promise<PaperEntity[]>;
  abstract findBySlug(slug: string): Promise<PaperEntity | null>;
  abstract findByTranslationKey(translationKey: string): Promise<PaperEntity[]>;
  abstract findByTranslationKeys(translationKeys: string[]): Promise<PaperEntity[]>;
  abstract create(record: NewPaperRecord): Promise<PaperEntity>;
  abstract save(entity: PaperEntity): Promise<PaperEntity>;
  abstract deleteBySlug(slug: string): Promise<boolean>;
}
