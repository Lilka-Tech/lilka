import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeChunkEntity } from '../entities/knowledge-chunk.entity';

export abstract class KnowledgeChunkRepository {
  abstract saveChunks(chunks: Partial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]>;
  abstract searchSimilar(knowledgeBaseIds: UUID[], embedding: number[], limit: number): Promise<KnowledgeChunkEntity[]>;
}
