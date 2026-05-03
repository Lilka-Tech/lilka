import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import type { ConversationCreateData } from '../dtos/conversation.dto';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

export type { ConversationCreateData };

@Injectable()
export class CreateConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
  ) {
    this.logger.setContext(CreateConversationUseCase.name);
  }

  async execute(data: ConversationCreateData): Promise<Result<ConversationEntity>> {
    return ResultHelper.executeWithLogs(
      this.logger,
      `input=${JSON.stringify({ title: data.title, kind: data.kind, surface: data.surface ?? 'chat', targetId: data.targetId })}`,
      async () => {
        const saved = await this.conversationRepository.create({
          title: data.title,
          kind: data.kind,
          surface: data.surface ?? 'chat',
          targetId: data.targetId,
          projectId: data.projectId ?? null,
          messages: [],
          pinned: false,
        });

        const [result, error] = await this.queryConversationByIdUseCase.execute(saved.id);
        if (error || !result) {
          throw error || new NotFoundException(`Conversation ${saved.id} not found`);
        }
        return result;
      },
    );
  }
}
