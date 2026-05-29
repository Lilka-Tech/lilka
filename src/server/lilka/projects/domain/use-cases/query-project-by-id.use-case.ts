import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { ConversationProjectContract } from '../contracts/conversation-project.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export interface ProjectWithConversations {
  project: ProjectEntity;
  conversationIds: string[];
}

@Injectable()
export class QueryProjectByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly conversationProjectContract: ConversationProjectContract,
  ) {
    this.logger.setContext(QueryProjectByIdUseCase.name);
  }

  async execute(id: string): Promise<Result<ProjectWithConversations | null>> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    const result = await ResultHelper.execute(async () => {
      const project = await this.projectRepository.findById(id);
      if (!project) {
        return null;
      }

      const conversationIds = await this.conversationProjectContract.findConversationIdsByProjectId(id);
      return { project, conversationIds };
    });
    this.logger.info('completed');
    return result;
  }
}
