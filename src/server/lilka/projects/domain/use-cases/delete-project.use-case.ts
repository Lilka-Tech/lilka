import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { ConversationProjectContract } from '../contracts/conversation-project.contract';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    @InjectPinoLogger(DeleteProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly conversationProjectContract: ConversationProjectContract,
  ) {
    this.logger.setContext(DeleteProjectUseCase.name);
  }

  async execute(id: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const existing = await this.projectRepository.findById(id);
      if (!existing) {
        this.logger.warn(`not found id=${id}`);
        throw new NotFoundException(`Project ${id} not found`);
      }

      await this.conversationProjectContract.clearProjectIdByProject(id);
      this.logger.info(`cleared projectId from associated conversations for project=${id}`);

      await this.projectRepository.delete(id);
      this.logger.info(`completed id=${id}`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
