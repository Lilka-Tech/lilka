import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeLabEntity } from '../entities/knowledge-lab.entity';

export abstract class KnowledgeLabRepository {
  abstract projectExists(projectId: UUID): Promise<boolean>;
  abstract findAll(): Promise<KnowledgeLabEntity[]>;
  abstract findById(id: UUID): Promise<KnowledgeLabEntity>;
  abstract findByProjectId(projectId: UUID): Promise<KnowledgeLabEntity[]>;
  abstract create(data: DeepPartial<KnowledgeLabEntity>): Promise<KnowledgeLabEntity>;
  abstract update(id: UUID, data: DeepPartial<KnowledgeLabEntity>): Promise<KnowledgeLabEntity>;
  abstract delete(id: UUID): Promise<KnowledgeLabEntity>;
}
