import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import type { WorkspaceRequest, WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';

@Injectable()
export class CreateConversationUseCase {
  constructor(
    @InjectPinoLogger(CreateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly worktrees: WorktreeService,
    private readonly targetScope: ConversationTargetScopeService,
  ) {}

  async execute(
    initialData: DeepPartial<ConversationEntity> & { workspace?: WorkspaceRequest; newWorktreeBaseBranches?: Record<string, string> },
  ): Promise<ConversationEntity> {
    let data: DeepPartial<ConversationEntity> & { workspace?: WorkspaceRequest; newWorktreeBaseBranches?: Record<string, string> } = initialData;

    this.logger.info(`Creating conversation with title ${data.title}`);
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title || title.length > 200) throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
      data = { ...data, title };
    }

    await this.targetScope.assertTarget({
      kind: data.kind,
      targetId: data.targetId as string | null | undefined,
      projectId: data.projectId as string | null | undefined,
    });
    const baselineSha = data.baselineSha ?? null;
    const workspaceRequest = data.workspace ?? (data.newWorktreeBaseBranches ? { mode: 'isolated', baseBranches: data.newWorktreeBaseBranches } : undefined);
    const conversationId = data.projectId && workspaceRequest ? randomUUID() : undefined;
    const requestedSelection = data.workspaceSelection as WorkspaceSelection | null | undefined;
    // Plain folders and Default can host chats without inventing a Git selection.
    // Explicit selections and isolated requests retain the strict Git validation.
    const usesPlainFolder = Boolean(
      data.projectId &&
        !requestedSelection &&
        (!workspaceRequest || workspaceRequest.mode === 'current') &&
        !(await this.worktrees.listProjectWorktrees(data.projectId as string)).repositories.length,
    );
    const workspaceSelection = usesPlainFolder
      ? null
      : workspaceRequest && data.projectId && conversationId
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
        parentConversationId: data.parentConversationId ?? null,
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
