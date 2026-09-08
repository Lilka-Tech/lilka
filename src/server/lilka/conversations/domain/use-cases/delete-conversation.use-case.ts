import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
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
    private readonly moduleRef: ModuleRef,
  ) {}

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    await this.conversationRepository.findConversationById(id);
    // Resolve at execution time: Messages consumes Conversations and owns the
    // running streams. Await cancellation before cascading persisted history.
    const generations = this.moduleRef.get(ConversationGenerationRunService, { strict: false });
    const active = await generations.queryActiveByConversationId(id);
    if (active) await generations.cancel({ runId: active.runId, conversationId: id });
    await this.moduleRef.get(AcpWarmSessionService, { strict: false }).releaseForConversation(id);
    const conversation = await this.conversationRepository.deleteConversation(id);
    const cleanup = await this.worktrees.cleanupOwnedSelection('conversation', id, conversation.workspaceSelection);
    for (const preserved of cleanup.filter((entry) => entry.outcome === 'preserved')) {
      this.logger.warn(`Preserved orphan worktree ${preserved.worktreePath}: ${preserved.reason}`);
    }

    this.logger.info(`Conversation with id ${id} deleted`);

    return conversation;
  }
}
