import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class DeleteConversationUseCase {
  constructor(
    @InjectPinoLogger(DeleteConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly worktrees: WorktreeService,
  ) {}

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    const conversation = await this.conversationRepository.deleteConversation(id);
    const cleanup = await this.worktrees.cleanupOwnedSelection('conversation', id, conversation.workspaceSelection);
    for (const preserved of cleanup.filter((entry) => entry.outcome === 'preserved')) {
      this.logger.warn(`Preserved orphan worktree ${preserved.worktreePath}: ${preserved.reason}`);
    }

    this.logger.info(`Conversation with id ${id} deleted`);

    return conversation;
  }
}
