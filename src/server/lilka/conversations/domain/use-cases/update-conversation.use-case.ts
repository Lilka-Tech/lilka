import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    @InjectPinoLogger(UpdateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly targetScope: ConversationTargetScopeService,
  ) {}

  async execute({ id, ...data }: DeepPartial<ConversationEntity> & { id: UUID }): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title || title.length > 200) throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
      data = { ...data, title };
    }


    if (data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined) {
      const current = await this.conversationRepository.findConversationById(id);
      await this.targetScope.assertTarget({
        kind: data.kind ?? current.kind,
        targetId: (data.targetId !== undefined ? data.targetId : current.targetId) as string | null | undefined,
        projectId: (data.projectId !== undefined ? data.projectId : current.projectId) as string | null | undefined,
      });
    }
    return await this.conversationRepository.updateConversation(id, data);
  }
}
