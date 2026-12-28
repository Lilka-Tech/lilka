import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { HomeDotAgentsConversationService } from '../../application/services/home-dotagents-conversation.service';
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
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly homeDotAgents?: HomeDotAgentsConversationService,
  ) {}

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    const existing = await this.conversationRepository.findConversationMetadataById(id);
    const closing = existing.projectId && existing.kind !== ConversationKind.AGENCY && !existing.archived;
    const sink = closing ? this.moduleRef.get(ScopedLifecycleSink, { strict: false }) : null;
    const runId = randomUUID();
    const lifecycle = {
      boundary: 'run' as const,
      operationId: runId,
      runId,
      planRevision: 0,
      projectId: existing.projectId ?? undefined,
      agentId: existing.kind === ConversationKind.AGENT ? (existing.targetId ?? undefined) : undefined,
      conversationId: id,
      trigger: 'manual' as const,
      operationKind: 'conversation-delete',
    };
    if (closing) {
      await sink?.emit({ ...lifecycle, boundary: 'context', phase: 'before', operationKind: 'reset', operationId: `session-reset:${id}:${runId}` });
      await sink?.emit({ ...lifecycle, phase: 'before' });
    }

    try {
      await this.deleteSideChildren(id);
      await this.cancelRunningGeneration(id);
      const conversation = await this.conversationRepository.deleteConversation(id, { includeMessages: false });
      await this.cleanupOwnedWorktree(id, existing, conversation);
      if (!existing.projectId && this.homeDotAgents) {
        await this.homeDotAgents.deleteHomeConversation(id).catch((error) => {
          this.logger.warn(`Failed removing Home conversation ${id} from ~/.agents: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
      this.logger.info(`Conversation with id ${id} deleted`);
      if (closing) await sink?.emit({ ...lifecycle, phase: 'after' });
      return conversation;
    } catch (error) {
      if (closing) await sink?.emit({ ...lifecycle, phase: 'error' });
      throw error;
    }
  }

  private async deleteSideChildren(id: UUID): Promise<void> {
    // Side chats are hidden children reachable only through this parent.
    const sideChildren = await this.conversationRepository.findSideChildren(id);
    for (const child of sideChildren) {
      try {
        await this.execute(child.id);
      } catch (error) {
        this.logger.warn(`Failed to delete side chat ${child.id} of parent ${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async cancelRunningGeneration(id: UUID): Promise<void> {
    // Messages owns active streams; await cancellation before deleting history.
    const generations = this.moduleRef.get(ConversationGenerationRunService, { strict: false });
    const active = await generations.queryActiveByConversationId(id);
    if (active) await generations.cancel({ runId: active.runId, conversationId: id });
    await this.moduleRef.get(AcpWarmSessionService, { strict: false }).releaseForConversation(id);
  }

  private async cleanupOwnedWorktree(id: UUID, existing: ConversationEntity, conversation: ConversationEntity): Promise<void> {
    // A side chat inherits its parent's selection and does not own its worktree.
    if (existing.parentConversationId) {
      this.logger.info(`Skipping worktree cleanup for side chat ${id}; owned by parent ${existing.parentConversationId}`);
      return;
    }
    const cleanup = await this.worktrees.cleanupOwnedSelection('conversation', id, conversation.workspaceSelection);
    for (const preserved of cleanup.filter((entry) => entry.outcome === 'preserved')) {
      this.logger.warn(`Preserved orphan worktree ${preserved.worktreePath}: ${preserved.reason}`);
    }
    await this.remoteGitBranches?.cleanupOwner('conversation', id);
  }
}
