import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';

export abstract class KnowledgeSourceRepository {
  abstract findByLabId(labId: UUID): Promise<KnowledgeSourceEntity[]>;
  abstract findById(id: UUID): Promise<KnowledgeSourceEntity>;
  abstract create(data: DeepPartial<KnowledgeSourceEntity>): Promise<KnowledgeSourceEntity>;
  abstract update(id: UUID, data: DeepPartial<KnowledgeSourceEntity>): Promise<KnowledgeSourceEntity>;
  abstract delete(id: UUID): Promise<KnowledgeSourceEntity>;
  abstract findPendingOrStale(): Promise<KnowledgeSourceEntity[]>;
}
