import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { ConversationProjectContract } from '../contracts/conversation-project.contract';
import { type AddConversationInput, ProjectDto } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { AddConversationInput };

@Injectable()
export class AddConversationToProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly conversationProjectContract: ConversationProjectContract,
  ) {
    this.logger.setContext(AddConversationToProjectUseCase.name);
  }

  async execute(data: AddConversationInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, conversationId: data.conversationId })}`);
    try {
      const parseResult = ProjectDto.AddConversationInput.safeParse(data);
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

      const conversation = await this.conversationProjectContract.findConversationById(conversationId);
      if (!conversation) {
        this.logger.warn(`conversation not found id=${conversationId}`);
        throw new NotFoundException(`Conversation ${conversationId} not found`);
      }

      await this.conversationProjectContract.updateProjectId(conversationId, projectId);
      this.logger.info(`set projectId=${projectId} on conversation=${conversationId}`);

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
