import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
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

    const existing = await this.conversationRepository.findConversationById(id);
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
      trigger: 'manual' as const,
      operationKind: 'conversation-delete',
    };
    if (closing) await sink?.emit({ ...lifecycle, phase: 'before' });

    try {
      // Side chats are hidden children reachable only through this parent; deleting
      // the parent must not leave them orphaned and unreachable. Cascade-delete them
      // first so their streams and worktrees are cleaned up through the same path.
      const sideChildren = await this.conversationRepository.findSideChildren(id);
      for (const child of sideChildren) {
        try {
          await this.execute(child.id);
        } catch (error) {
          this.logger.warn(`Failed to delete side chat ${child.id} of parent ${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      // Resolve at execution time: Messages consumes Conversations and owns the
      // running streams. Await cancellation before cascading persisted history.
      const generations = this.moduleRef.get(ConversationGenerationRunService, { strict: false });
      const active = await generations.queryActiveByConversationId(id);
      if (active) await generations.cancel({ runId: active.runId, conversationId: id });
      await this.moduleRef.get(AcpWarmSessionService, { strict: false }).releaseForConversation(id);
      const conversation = await this.conversationRepository.deleteConversation(id);
      // Side chats inherit (copy verbatim) the parent's workspaceSelection so they run
      // in the same worktree as the parent. They are NOT the owner of that worktree —
      // the parent (and its siblings) still use it. Cleaning it up here would
      // `git worktree remove` a worktree still in use, discarding the parent's work.
      // The owning parent handles cleanup when it is itself deleted.
      if (existing.parentConversationId) {
        this.logger.info(`Skipping worktree cleanup for side chat ${id}; owned by parent ${existing.parentConversationId}`);
      } else {
        const cleanup = await this.worktrees.cleanupOwnedSelection('conversation', id, conversation.workspaceSelection);
        for (const preserved of cleanup.filter((entry) => entry.outcome === 'preserved')) {
          this.logger.warn(`Preserved orphan worktree ${preserved.worktreePath}: ${preserved.reason}`);
        }
      }

      this.logger.info(`Conversation with id ${id} deleted`);

      if (closing) await sink?.emit({ ...lifecycle, phase: 'after' });

      return conversation;
    } catch (error) {
      if (closing) await sink?.emit({ ...lifecycle, phase: 'error' });
      throw error;
    }
  }
}
