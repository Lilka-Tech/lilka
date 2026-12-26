import type { PaperEntity } from '../entities/paper.entity';

export interface ListPapersFilter {
  includeDrafts: boolean;
  category?: string;
  tag?: string;
}

export type NewPaperRecord = Omit<PaperEntity, 'id' | 'createdAt' | 'updatedAt'>;

export abstract class PaperRepository {
  abstract list(filter: ListPapersFilter): Promise<PaperEntity[]>;
  abstract findBySlug(slug: string): Promise<PaperEntity | null>;
  abstract create(record: NewPaperRecord): Promise<PaperEntity>;
  abstract save(entity: PaperEntity): Promise<PaperEntity>;
  abstract deleteBySlug(slug: string): Promise<boolean>;
}
