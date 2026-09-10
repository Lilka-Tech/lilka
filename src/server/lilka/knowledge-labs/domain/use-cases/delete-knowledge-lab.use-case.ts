import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

@Injectable()
export class DeleteKnowledgeLabUseCase {
  constructor(
    @InjectPinoLogger(DeleteKnowledgeLabUseCase.name)
    private readonly logger: PinoLogger,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(id: UUID) {
    this.logger.info(`Deleting knowledge lab ${id}`);
    const target = await this.labRepository.findById(id);
    if (target.isDefault) {
      throw new BadRequestException('O Knowledge Lab padrão do projeto não pode ser excluído.');
    }
    const lab = await this.labRepository.delete(id);
    this.logger.info(`Knowledge lab ${id} deleted`);
    return lab;
  }
}
