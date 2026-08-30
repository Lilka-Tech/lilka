import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class CreateConversationUseCase {
  constructor(
    @InjectPinoLogger(CreateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly worktrees: WorktreeService,
  ) {}

  async execute(data: DeepPartial<ConversationEntity> & { newWorktreeBaseBranches?: Record<string, string> }): Promise<ConversationEntity> {
    this.logger.info(`Creating conversation with title ${data.title}`);

    // Creation is intentionally cheap: the effective workspace is provisioned
    // lazily by the central resolver on first use.
    const baselineSha = data.baselineSha ?? null;

    const conversationId = data.newWorktreeBaseBranches ? randomUUID() : undefined;
    const requestedSelection = data.workspaceSelection as WorkspaceSelection | null | undefined;
    const workspaceSelection =
      data.newWorktreeBaseBranches && data.projectId && conversationId
        ? await this.worktrees.createManagedSelection({
            projectId: data.projectId as string,
            ownerKind: 'conversation',
            ownerId: conversationId,
            baseBranches: data.newWorktreeBaseBranches,
            fallback: requestedSelection ?? null,
          })
        : (requestedSelection ?? null);
    let conversation: ConversationEntity;
    try {
      conversation = await this.conversationRepository.createConversation({
        ...(conversationId ? { id: conversationId } : {}),
        title: data.title,
        kind: data.kind,
        surface: data.surface ?? ConversationSurface.CHAT,
        targetId: data.targetId ?? null,
        targetName: data.targetName ?? null,
        projectId: data.projectId ?? null,
        linkedTaskId: data.linkedTaskId ?? null,
        baselineSha,
        workspaceSelection,
      });
    } catch (error) {
      if (conversationId && workspaceSelection) await this.worktrees.removeManagedSelection(workspaceSelection);
      throw error;
    }

    this.logger.info(`Conversation with id ${conversation.id} created (baselineSha=${baselineSha ?? 'none'})`);

    return conversation;
  }
}
