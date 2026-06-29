import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { EmbeddingService } from '../contracts/embedding-service.contract';
import { KnowledgeChunkRepository } from '../repositories/knowledge-chunk.repository';

@Injectable()
export class RetrieveKnowledgeUseCase {
  constructor(
    private readonly embeddingService: EmbeddingService,
    private readonly chunkRepository: KnowledgeChunkRepository,
  ) {}

  async execute(knowledgeBaseIds: UUID[], query: string, limit = 5): Promise<{ content: string }[]> {
    if (!knowledgeBaseIds || knowledgeBaseIds.length === 0) return [];
    
    const embedding = await this.embeddingService.embedContent(query);
    const chunks = await this.chunkRepository.searchSimilar(knowledgeBaseIds, embedding, limit);
    return chunks.map((c) => ({ content: c.content }));
  }
}
