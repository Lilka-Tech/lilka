import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

@Injectable()
export class QueryKnowledgeLabsUseCase {
  constructor(
    @InjectPinoLogger(QueryKnowledgeLabsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(projectId?: UUID | null) {
    this.logger.info('Querying knowledge labs');
    if (projectId) {
      return this.labRepository.findByProjectId(projectId);
    }
    return this.labRepository.findAll();
  }
}
