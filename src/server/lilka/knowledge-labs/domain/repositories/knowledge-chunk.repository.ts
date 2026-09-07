import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeChunkEntity } from '../entities/knowledge-chunk.entity';

export interface ChunkSearchOptions {
  labId: UUID;
  query: string;
  limit?: number;
  chunkTypes?: string[];
}

export interface PublishKnowledgeSourceInput {
  sourceId: UUID;
  sourceVersionId: UUID;
  jobId: UUID;
  contentHash: string;
  chunks: DeepPartial<KnowledgeChunkEntity>[];
}

export abstract class KnowledgeChunkRepository {
  abstract findBySourceId(sourceId: UUID): Promise<KnowledgeChunkEntity[]>;
  abstract findByLabId(labId: UUID, options?: { limit?: number; offset?: number }): Promise<KnowledgeChunkEntity[]>;
  abstract findById(id: UUID): Promise<KnowledgeChunkEntity>;
  abstract createMany(chunks: DeepPartial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]>;
  abstract replaceSourceChunks(sourceId: UUID, chunks: DeepPartial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]>;
  abstract publishSource(input: PublishKnowledgeSourceInput): Promise<KnowledgeChunkEntity[]>;
  abstract deleteBySourceId(sourceId: UUID): Promise<void>;
  abstract search(options: ChunkSearchOptions): Promise<KnowledgeChunkEntity[]>;
  abstract countByLabId(labId: UUID): Promise<number>;
}
