import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeChunkRepository } from '../repositories/knowledge-chunk.repository';

export interface SearchKnowledgeInput {
  labId: UUID;
  query: string;
  limit?: number;
  chunkTypes?: string[];
}

@Injectable()
export class SearchKnowledgeUseCase {
  constructor(
    @InjectPinoLogger(SearchKnowledgeUseCase.name)
    private readonly logger: PinoLogger,
    private readonly chunkRepository: KnowledgeChunkRepository,
  ) {}

  async execute(input: SearchKnowledgeInput) {
    this.logger.info(`Searching knowledge in lab ${input.labId}: "${input.query}"`);
    const chunks = await this.chunkRepository.search({
      labId: input.labId,
      query: input.query,
      limit: input.limit ?? 10,
      chunkTypes: input.chunkTypes,
    });
    this.logger.info(`Found ${chunks.length} results`);
    return chunks;
  }
}
