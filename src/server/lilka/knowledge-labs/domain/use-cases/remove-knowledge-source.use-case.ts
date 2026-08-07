import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeChunkRepository } from '../repositories/knowledge-chunk.repository';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';

@Injectable()
export class RemoveKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(RemoveKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly chunkRepository: KnowledgeChunkRepository,
  ) {}

  async execute(sourceId: UUID) {
    this.logger.info(`Removing source ${sourceId}`);
    await this.chunkRepository.deleteBySourceId(sourceId);
    const source = await this.sourceRepository.delete(sourceId);
    this.logger.info(`Source ${sourceId} and its chunks removed`);
    return source;
  }
}
