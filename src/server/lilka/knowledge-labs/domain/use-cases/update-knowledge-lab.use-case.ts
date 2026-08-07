import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface UpdateKnowledgeLabInput {
  name?: string;
  description?: string | null;
  tags?: string[];
  status?: 'active' | 'archived';
}

@Injectable()
export class UpdateKnowledgeLabUseCase {
  constructor(
    @InjectPinoLogger(UpdateKnowledgeLabUseCase.name)
    private readonly logger: PinoLogger,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(id: UUID, input: UpdateKnowledgeLabInput) {
    this.logger.info(`Updating knowledge lab ${id}`);
    const lab = await this.labRepository.update(id, input);
    this.logger.info(`Knowledge lab ${lab.id} updated`);
    return lab;
  }
}
