import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeNoteEntity } from '../entities/knowledge-note.entity';

export abstract class KnowledgeNoteRepository {
  abstract findByLabId(labId: UUID, options?: { status?: string }): Promise<KnowledgeNoteEntity[]>;
  abstract findById(id: UUID): Promise<KnowledgeNoteEntity>;
  abstract create(data: DeepPartial<KnowledgeNoteEntity>): Promise<KnowledgeNoteEntity>;
  abstract update(id: UUID, data: DeepPartial<KnowledgeNoteEntity>): Promise<KnowledgeNoteEntity>;
  abstract delete(id: UUID): Promise<void>;
}
