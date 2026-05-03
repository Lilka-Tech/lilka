import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { ConversationProjectContract } from '../contracts/conversation-project.contract';
import { ProjectDto, type RemoveConversationInput } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { RemoveConversationInput };

@Injectable()
export class RemoveConversationFromProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly conversationProjectContract: ConversationProjectContract,
  ) {
    this.logger.setContext(RemoveConversationFromProjectUseCase.name);
  }

  async execute(data: RemoveConversationInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, conversationId: data.conversationId })}`);
    try {
      const parseResult = ProjectDto.RemoveConversationInput.safeParse(data);
      if (!parseResult.success) {
        this.logger.warn(`validation error=${parseResult.error.message}`);
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, conversationId } = parseResult.data;

      const existing = await this.projectRepository.findById(projectId);
      if (!existing) {
        this.logger.warn(`project not found id=${projectId}`);
        throw new NotFoundException(`Project ${projectId} not found`);
      }

      await this.conversationProjectContract.updateProjectId(conversationId, null);
      this.logger.info(`cleared projectId on conversation=${conversationId}`);

      await this.projectRepository.update(projectId, { updatedAt: new Date() });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        this.logger.error(`error=Project ${projectId} not found after update`);
        throw new NotFoundException(`Project ${projectId} not found after update`);
      }

      this.logger.info(`completed projectId=${projectId} conversationId=${conversationId}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
