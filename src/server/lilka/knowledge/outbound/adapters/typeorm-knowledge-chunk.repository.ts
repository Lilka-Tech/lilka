import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeChunkEntity } from '../../domain/entities/knowledge-chunk.entity';
import { KnowledgeChunkRepository } from '../../domain/repositories/knowledge-chunk.repository';

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

@Injectable()
export class TypeOrmKnowledgeChunkRepository extends KnowledgeChunkRepository {
  constructor(
    @InjectRepository(KnowledgeChunkEntity)
    private readonly repo: Repository<KnowledgeChunkEntity>,
  ) {
    super();
  }

  async saveChunks(chunks: Partial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]> {
    const created = this.repo.create(chunks);
    return this.repo.save(created);
  }

  async searchSimilar(knowledgeBaseIds: UUID[], embedding: number[], limit: number): Promise<KnowledgeChunkEntity[]> {
    if (knowledgeBaseIds.length === 0) return [];
    
    // Fetch chunks for the requested KBs
    const chunks = await this.repo.find({
      where: {
        document: {
          knowledgeBaseId: In(knowledgeBaseIds),
        },
      },
      relations: ['document'],
    });

    if (chunks.length === 0) return [];

    // Compute cosine similarity and sort in-memory (MVP for SQLite)
    const scoredChunks = chunks.map(chunk => {
      const similarity = cosineSimilarity(embedding, chunk.embedding);
      return { chunk, similarity };
    });

    scoredChunks.sort((a, b) => b.similarity - a.similarity);

    return scoredChunks.slice(0, limit).map(s => s.chunk);
  }
}
