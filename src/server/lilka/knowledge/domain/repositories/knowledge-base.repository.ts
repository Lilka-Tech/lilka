import type { KnowledgeBaseEntity } from '../entities/knowledge-base.entity';

export abstract class KnowledgeBaseRepository {
  abstract save(knowledgeBase: Partial<KnowledgeBaseEntity>): Promise<KnowledgeBaseEntity>;
  abstract findAll(): Promise<KnowledgeBaseEntity[]>;
}
