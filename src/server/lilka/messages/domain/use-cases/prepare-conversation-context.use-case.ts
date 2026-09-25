import { Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { decodeCompressionHookSelection } from '../services/compression-hook-selection';
import { ConversationCompactionService } from '../services/conversation-compaction.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';
import { HookContentStore } from '../services/hook-content-store';
import type { EmittableLifecycleEvent } from '../services/stable-agent-lifecycle';

const COMPACTION_SUMMARY_RESERVE_TOKENS = 1600;
type CompactionScope = { agentId?: UUID; userId?: UUID; generationRunId?: string };

@Injectable()
export class PrepareConversationContextUseCase {
  constructor(
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly messagesRepository: MessagesRepository,
    private readonly checkpoints: ContextCheckpointService,
    private readonly compactionService: ConversationCompactionService,
    private readonly aiPort: AiPort,
    @InjectPinoLogger(PrepareConversationContextUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly hookSink?: ScopedLifecycleSink,
    @Optional() private readonly hookContent?: HookContentStore,
  ) {}

  async compactNow(input: {
    conversationId: UUID;
    backend: 'model' | 'acp';
    model?: ModelEntity;
    projectId?: UUID | null;
    focusInstruction?: string;
    agentId?: UUID;
    userId?: UUID;
    generationRunId?: string;
  }): Promise<ContextCheckpointEntity | null> {
    const durableHistory = (await this.messagesRepository.findHistoryByConversationId(input.conversationId)).filter(
      (message) =>
        !message.supersededAt &&
        message.contextExclusionReason !== 'superseded_by_revision' &&
        message.contextExclusionReason !== AgentContextStrategy.COMPACTION,
    );
    const activeCheckpoint = await this.checkpoints.findActive('conversation', input.conversationId);
    const alreadyCompacted = new Set(
      (activeCheckpoint?.sourceReferences ?? []).filter((reference) => reference.startsWith('message:')).map((reference) => reference.slice('message:'.length)),
    );
    // Keep the latest complete turn verbatim. Manual compaction is useful even
    // before the automatic threshold, but should never erase the immediate
    // conversational hand-off.
    const eligible = durableHistory.filter((message) => !alreadyCompacted.has(message.id));
    const messages = eligible.slice(0, Math.max(0, eligible.length - 2));
    if (messages.length === 0) return activeCheckpoint;
    const checkpoint = await this.updateCompaction(
      input.conversationId,
      activeCheckpoint,
      messages,
      input.backend,
      input.model,
      input.projectId,
      null,
      input.focusInstruction,
      { agentId: input.agentId, userId: input.userId, generationRunId: input.generationRunId },
    );
    if (!checkpoint || checkpoint.id === activeCheckpoint?.id) return checkpoint;
    await this.messagesRepository.markMessagesExcludedFromContext(
      messages.map((message) => message.id),
      AgentContextStrategy.COMPACTION,
    );
    return checkpoint;
  }

  async execute(input: {
    conversationId: UUID;
    strategy: AgentContextStrategy;
    history: MessageEntity[];
    durableHistory?: MessageEntity[];
    currentPrompt: ParsedUserPrompt[];
    backend?: 'model' | 'acp';
    model?: ModelEntity;
    contextOverhead?: string[];
    projectId?: UUID | null;
    traceId?: string | null;
    agentId?: UUID;
    userId?: UUID;
    generationRunId?: string;
  }): Promise<{ history: MessageEntity[]; conversationContext?: string; checkpoint?: ContextCheckpointEntity; checkpointCreated?: boolean }> {
    const backend = input.backend ?? 'model';
    const strategy = input.strategy;
    this.logger.info(
      `Preparing conversation context: ${JSON.stringify({ conversationId: input.conversationId, requestedStrategy: input.strategy, strategy, backend })}`,
    );

    if (strategy === AgentContextStrategy.COMPACTION) {
      return this.prepareCompactionContext(input);
    }

    if (backend === 'acp') return { history: input.history };
    const window = this.historyWindow.boundWithExclusions(this.requireModel(input));
    await this.messagesRepository.markMessagesExcludedFromContext(
      window.excluded.map((message) => message.id),
      AgentContextStrategy.SLIDING_WINDOW,
    );

    this.logger.info(
      `Prepared sliding window context: ${JSON.stringify({ conversationId: input.conversationId, retained: window.history.length, excluded: window.excluded.length })}`,
    );
    return { history: window.history };
  }

  private async prepareCompactionContext(input: {
    conversationId: UUID;
    history: MessageEntity[];
    durableHistory?: MessageEntity[];
    currentPrompt: ParsedUserPrompt[];
    backend?: 'model' | 'acp';
    model?: ModelEntity;
    contextOverhead?: string[];
    projectId?: UUID | null;
    traceId?: string | null;
    agentId?: UUID;
    userId?: UUID;
    generationRunId?: string;
  }): Promise<{ history: MessageEntity[]; conversationContext?: string; checkpoint?: ContextCheckpointEntity; checkpointCreated?: boolean }> {
    const storedActiveCheckpoint = await this.checkpoints.findActive('conversation', input.conversationId);
    const activeCheckpoint = this.usableCheckpoint(storedActiveCheckpoint, input.durableHistory);
    const backend = input.backend ?? 'model';
    const canonicalHistory = this.canonicalHistory(input.history, input.durableHistory, activeCheckpoint);
    if (backend === 'acp') return this.acpCompactionContext(canonicalHistory, activeCheckpoint);
    const window = this.historyWindow.boundWithExclusions({
      ...this.requireModel({ ...input, history: canonicalHistory }),
      contextOverhead: [...(input.contextOverhead ?? []), activeCheckpoint?.summary ?? '', this.summaryReserve()],
    });
    const checkpoint = await this.updateCompaction(
      input.conversationId,
      activeCheckpoint,
      window.excluded,
      backend,
      input.model,
      input.projectId,
      input.traceId,
      undefined,
      { agentId: input.agentId, userId: input.userId, generationRunId: input.generationRunId },
    );

    await this.messagesRepository.markMessagesExcludedFromContext(
      window.excluded.map((message) => message.id),
      this.hookSink && checkpoint?.id === activeCheckpoint?.id ? AgentContextStrategy.SLIDING_WINDOW : AgentContextStrategy.COMPACTION,
    );

    this.logger.info(
      `Prepared compaction context: ${JSON.stringify({
        conversationId: input.conversationId,
        retained: window.history.length,
        compacted: window.excluded.length,
        hasSummary: Boolean(checkpoint?.summary),
      })}`,
    );

    return {
      history: window.history,
      conversationContext: checkpoint?.summary ? this.formatConversationContext(checkpoint.summary) : undefined,
      checkpoint: checkpoint ?? undefined,
      checkpointCreated: Boolean(checkpoint && checkpoint.id !== activeCheckpoint?.id),
    };
  }

  private usableCheckpoint(checkpoint: ContextCheckpointEntity | null, durableHistory?: MessageEntity[]): ContextCheckpointEntity | null {
    const supersededIds = new Set(
      (durableHistory ?? [])
        .filter((message) => Boolean(message.supersededAt) || message.contextExclusionReason === 'superseded_by_revision')
        .map((message) => message.id),
    );
    return checkpoint?.sourceReferences?.some((reference) => reference.startsWith('message:') && supersededIds.has(reference.slice('message:'.length) as UUID))
      ? null
      : checkpoint;
  }

  private canonicalHistory(history: MessageEntity[], durableHistory: MessageEntity[] | undefined, checkpoint: ContextCheckpointEntity | null): MessageEntity[] {
    return checkpoint
      ? history
      : (durableHistory ?? history).filter((message) => !message.supersededAt && message.contextExclusionReason !== 'superseded_by_revision');
  }

  private acpCompactionContext(history: MessageEntity[], checkpoint: ContextCheckpointEntity | null) {
    const compactedMessageIds = new Set(
      (checkpoint?.sourceReferences ?? []).filter((reference) => reference.startsWith('message:')).map((reference) => reference.slice('message:'.length)),
    );
    return {
      history: history.filter((message) => !compactedMessageIds.has(message.id)),
      conversationContext: checkpoint?.summary ? this.formatConversationContext(checkpoint.summary) : undefined,
      checkpoint: checkpoint ?? undefined,
      checkpointCreated: false,
    };
  }

  private async updateCompaction(
    conversationId: UUID,
    activeCheckpoint: ContextCheckpointEntity | null,
    excluded: MessageEntity[],
    backend: 'model' | 'acp',
    model?: ModelEntity,
    projectId?: UUID | null,
    traceId?: string | null,
    focusInstruction?: string,
    scope?: CompactionScope,
  ): Promise<ContextCheckpointEntity | null> {
    if (excluded.length === 0) return activeCheckpoint;
    const event = this.compressionEvent(conversationId, projectId, scope);
    let state: Record<string, unknown> = {};
    let compressionPrompt: { systemPrompt?: string; taskPrompt?: string } = {};
    try {
      if (event) {
        if (!scope?.generationRunId) await this.hookSink!.execute({ ...event, boundary: 'run', phase: 'before', trigger: 'manual' }, {});
        state = await this.hookSink!.execute(event, { context: { tokenCount: this.historyWindow.estimateMessagesTokens(excluded), conversationId } });
        const selected = this.compressionSelection(state);
        if (!selected) {
          await this.hookSink!.execute({ ...event, phase: 'after' }, { context: state.context });
          return activeCheckpoint;
        }
        compressionPrompt = selected;
      } else if (this.hookSink) return activeCheckpoint;
      const checkpoint = await this.compactSelected({
        conversationId,
        activeCheckpoint,
        excluded,
        backend,
        model,
        projectId,
        traceId,
        focusInstruction,
        compressionPrompt,
      });
      if (event) await this.hookSink!.execute({ ...event, phase: 'after' }, { context: state.context });
      return checkpoint;
    } catch (error) {
      if (event) await this.hookSink!.execute({ ...event, phase: 'error' }, { context: state.context });
      throw error;
    } finally {
      if (event && !scope?.generationRunId) await this.hookSink!.execute({ ...event, boundary: 'run', phase: 'after' }, {});
    }
  }

  private compressionEvent(conversationId: UUID, projectId?: UUID | null, scope?: CompactionScope): EmittableLifecycleEvent | null {
    if (!projectId || !this.hookSink || !this.hookContent) return null;
    return {
      boundary: 'context',
      phase: 'before',
      operationId: `compression:${conversationId}`,
      runId: scope?.generationRunId ?? `manual-compaction:${conversationId}`,
      planRevision: 0,
      userId: scope?.userId,
      projectId,
      agentId: scope?.agentId,
      operationKind: 'compression',
    };
  }

  private compressionSelection(state: Record<string, unknown>): { systemPrompt?: string; taskPrompt?: string } | null {
    const reference = (state.context as { messages?: unknown } | undefined)?.messages;
    return typeof reference === 'string' ? decodeCompressionHookSelection(this.hookContent!.take(reference)) : null;
  }

  private async compactSelected(input: {
    conversationId: UUID;
    activeCheckpoint: ContextCheckpointEntity | null;
    excluded: MessageEntity[];
    backend: 'model' | 'acp';
    model?: ModelEntity;
    projectId?: UUID | null;
    traceId?: string | null;
    focusInstruction?: string;
    compressionPrompt: { systemPrompt?: string; taskPrompt?: string };
  }): Promise<ContextCheckpointEntity | null> {
    const agentModel = input.backend === 'model' ? await this.resolveCompactionModel(input.model) : null;
    return this.compactionService.compact({
      conversationId: input.conversationId,
      existingCheckpoint: input.activeCheckpoint,
      messages: input.excluded,
      agentModel,
      focusInstruction: input.focusInstruction,
      compressionSystemPrompt: input.compressionPrompt.systemPrompt,
      compressionTaskPrompt: input.compressionPrompt.taskPrompt,
      modelMetadata: this.compactionModelMetadata(input.backend, input.model),
      projectId: input.projectId,
      traceId: input.traceId,
    });
  }

  private compactionModelMetadata(backend: 'model' | 'acp', model: ModelEntity | undefined): Record<string, unknown> {
    return {
      backend,
      modelId: model?.id ?? null,
      modelName: model?.name ?? null,
      provider: model?.provider?.name ?? 'ACP',
      contextWindow: model?.contextWindow ?? null,
    };
  }

  private async resolveCompactionModel(model?: ModelEntity): Promise<LanguageModel | null> {
    if (!model) return null;
    try {
      return await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    } catch (error) {
      this.logger.warn(`Failed to resolve model for compaction, using deterministic context fallback: ${error}`);
      return null;
    }
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
  }

  private formatConversationContext(summary: string): string {
    return summary;
  }

  private summaryReserve(): string {
    return 'x'.repeat(COMPACTION_SUMMARY_RESERVE_TOKENS * 4);
  }

  private requireModel<T extends { model?: ModelEntity }>(input: T): Omit<T, 'model'> & { model: ModelEntity } {
    if (!input.model) throw new Error('MODEL_CONTEXT_WINDOW_REQUIRED');
    return input as Omit<T, 'model'> & { model: ModelEntity };
  }
}
