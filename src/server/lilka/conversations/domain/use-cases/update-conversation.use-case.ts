import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationAutoIngestContract } from '../contracts/conversation-auto-ingest.contract';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';
import { ConversationTransitionService } from '../services/conversation-transition.service';
import type { UpdateConversationInput } from '../types/update-conversation.input';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    @InjectPinoLogger(UpdateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly targetScope: ConversationTargetScopeService,
    private readonly transitions: ConversationTransitionService,
    private readonly queryConversationById: QueryConversationByIdUseCase,
    @Optional() private readonly autoIngest?: ConversationAutoIngestContract,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async execute(input: UpdateConversationInput) {
    const { id, appendTransition, ...raw } = input;
    let data: DeepPartial<ConversationEntity> = { ...raw };
    this.logger.info(`Updating conversation with id ${id}`);
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title || title.length > 200) throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
      data = { ...data, title };
    }

    const needsPrior =
      data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined || data.archived !== undefined || appendTransition !== undefined;
    const prior = needsPrior ? await this.conversationRepository.findConversationById(id) : null;

    if (data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined) {
      await this.targetScope.assertTarget({
        kind: data.kind ?? prior!.kind,
        targetId: (data.targetId !== undefined ? data.targetId : prior!.targetId) as string | null | undefined,
        projectId: (data.projectId !== undefined ? data.projectId : prior!.projectId) as string | null | undefined,
      });
    }

    if (prior) {
      let transitionLog = this.transitions.list(prior);
      const baseConversation = () => ({ ...prior, transitionLog });

      if (data.targetId !== undefined && data.targetId !== prior.targetId && prior.kind === ConversationKind.AGENT) {
        // ACP option IDs/values belong to the selected agent's backend. Keeping
        // Cursor selections when switching to OpenCode overrides its defaults.
        data = { ...data, acpOptions: null };
        const from = prior.targetName?.trim() || 'Previous agent';
        const to = (typeof data.targetName === 'string' ? data.targetName : prior.targetName)?.trim() || 'New agent';
        if (from !== to) {
          transitionLog = this.transitions.append(baseConversation(), { kind: 'agent-switch', from, to }, prior.messages ?? []);
        }
      }

      if (appendTransition) {
        transitionLog = this.transitions.append(baseConversation(), appendTransition, prior.messages ?? []);
      }

      if (transitionLog.length !== this.transitions.list(prior).length) {
        data = { ...data, transitionLog };
      }
    }

    const closing = data.archived === true && prior && !prior.archived && prior.projectId && prior.kind !== ConversationKind.AGENCY;
    const sink = closing ? this.moduleRef?.get(ScopedLifecycleSink, { strict: false }) : undefined;
    const runId = randomUUID();
    const lifecycle = {
      boundary: 'run' as const,
      operationId: runId,
      runId,
      planRevision: 0,
      projectId: prior?.projectId ?? undefined,
      agentId: prior?.kind === ConversationKind.AGENT ? (prior.targetId ?? undefined) : undefined,
      trigger: 'manual' as const,
      operationKind: 'conversation-archive',
    };
    if (closing) await sink?.emit({ ...lifecycle, phase: 'before' });
    let updated: ConversationEntity;
    try {
      updated = await this.conversationRepository.updateConversation(id, data);
      if (closing) await sink?.emit({ ...lifecycle, phase: 'after' });
    } catch (error) {
      if (closing) await sink?.emit({ ...lifecycle, phase: 'error' });
      throw error;
    }

    if (data.memoryExtractionStatus === MemoryExtractionStatus.COMPLETED && updated.projectId && this.autoIngest) {
      try {
        await this.autoIngest.autoIngestConversationIfEnabled(updated.projectId, updated.id);
      } catch (error) {
        this.logger.warn(`Auto-ingest for conversation ${updated.id} failed (non-fatal): ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return this.queryConversationById.execute(id);
  }
}
