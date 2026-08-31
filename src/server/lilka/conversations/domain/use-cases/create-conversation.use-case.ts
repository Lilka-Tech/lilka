import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import type { WorkspaceRequest, WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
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

  async execute(
    data: DeepPartial<ConversationEntity> & { workspace?: WorkspaceRequest; newWorktreeBaseBranches?: Record<string, string> },
  ): Promise<ConversationEntity> {
    this.logger.info(`Creating conversation with title ${data.title}`);

    const baselineSha = data.baselineSha ?? null;
    const workspaceRequest = data.workspace ?? (data.newWorktreeBaseBranches ? { mode: 'isolated', baseBranches: data.newWorktreeBaseBranches } : undefined);
    const conversationId = data.projectId && workspaceRequest ? randomUUID() : undefined;
    const requestedSelection = data.workspaceSelection as WorkspaceSelection | null | undefined;
    const workspaceSelection =
      workspaceRequest && data.projectId && conversationId
        ? await this.worktrees.resolveRequest({
            projectId: data.projectId as string,
            ownerKind: 'conversation',
            ownerId: conversationId,
            request: workspaceRequest,
            fallback: requestedSelection ?? null,
          })
        : (requestedSelection ?? (data.projectId ? await this.worktrees.currentSelection(data.projectId as string) : null));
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
      if (conversationId && workspaceRequest?.mode === 'isolated' && workspaceSelection) await this.worktrees.removeManagedSelection(workspaceSelection);
      throw error;
    }

    this.logger.info(`Conversation with id ${conversation.id} created (baselineSha=${baselineSha ?? 'none'})`);

    return conversation;
  }
}
