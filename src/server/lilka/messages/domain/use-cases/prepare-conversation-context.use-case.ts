import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import type { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { decodeCompressionHookPayload, validateContextCompressionSummary } from '@/server/shared/specialized-agents/context-compression.contract';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { admissionJournalFor } from '../services/admission-journal';
import { decodeCompressionHookSelection } from '../services/compression-hook-selection';
import { contextCompactionThreshold } from '../services/context-window-policy';
import { ConversationCompactionService } from '../services/conversation-compaction.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';
import { admittedLanguageModel } from '../services/execution-admission';
import { HookContentStore } from '../services/hook-content-store';
import type { EmittableLifecycleEvent } from '../services/stable-agent-lifecycle';

const COMPACTION_SUMMARY_RESERVE_TOKENS = 1600;
type CompactionScope = { agentId?: UUID; userId?: UUID; generationRunId?: string };
type CompressionPrompt = { systemPrompt?: string; taskPrompt?: string; summary?: string; meta?: Record<string, unknown> };

@Injectable()
export class PrepareConversationContextUseCase {
  /** Per-conversation tail of in-flight compactions; serializes appliers so one state gets one checkpoint. */
  private static readonly compactionTails = new Map<string, Promise<unknown>>();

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
    @Optional() @InjectDataSource() private readonly admissionDataSource?: DataSource,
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
    const contextOwner = new ContextSourceOwner();
    try {
      return await this.compactNowOwned(input, contextOwner);
    } finally {
      contextOwner.close();
    }
  }

  private async compactNowOwned(
    input: Parameters<PrepareConversationContextUseCase['compactNow']>[0],
    contextOwner: ContextSourceOwner,
  ): Promise<ContextCheckpointEntity | null> {
    const capturedHistory = await this.messagesRepository.findHistoryByConversationId(input.conversationId, contextOwner);
    const activeCheckpoint = this.usableCheckpoint(
      await this.checkpoints.findActiveBounded('conversation', input.conversationId, contextOwner),
      capturedHistory,
    );
    const durableHistory = capturedHistory.filter(
      (message) =>
        !message.supersededAt &&
        message.contextExclusionReason !== 'superseded_by_revision' &&
        (!activeCheckpoint || message.contextExclusionReason !== AgentContextStrategy.COMPACTION),
    );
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

  async compactNowResult(input: Parameters<PrepareConversationContextUseCase['compactNow']>[0]) {
    const before = await this.checkpoints.findActiveIdentity('conversation', input.conversationId);
    const checkpoint = await this.compactNow(input);
    const changed = Boolean(checkpoint && checkpoint.id !== before?.id);
    return {
      status: changed ? ('completed' as const) : ('no_op' as const),
      strategy:
        changed && checkpoint
          ? checkpoint.reason.includes('fallback')
            ? ('fallback' as const)
            : checkpoint.modelCallId
              ? ('llm' as const)
              : ('hook' as const)
          : null,
      checkpoint,
    };
  }

  async execute(input: {
    contextOwner: ContextSourceOwner;
    conversationId: UUID;
    strategy: AgentContextStrategy;
    history: MessageEntity[];
    durableHistory?: MessageEntity[];
    currentMessageId?: UUID;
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
    return this.executeOwned(input);
  }

  private async executeOwned(
    input: Parameters<PrepareConversationContextUseCase['execute']>[0] & { contextOwner: ContextSourceOwner },
  ): Promise<{ history: MessageEntity[]; conversationContext?: string; checkpoint?: ContextCheckpointEntity; checkpointCreated?: boolean }> {
    const backend = input.backend ?? 'model';
    const strategy = input.strategy;
    this.logger.info(
      `Preparing conversation context: ${JSON.stringify({ conversationId: input.conversationId, requestedStrategy: input.strategy, strategy, backend })}`,
    );

    const automaticLimit = backend === 'model' ? contextCompactionThreshold(input.model?.contextWindow) : null;
    const hookLimitReached = Boolean(
      this.hookSink &&
        automaticLimit &&
        typeof this.historyWindow.estimatePromptTokens === 'function' &&
        this.contextTokenCount(input, input.history, null) >= automaticLimit,
    );
    const hasHookCheckpoint =
      this.hookSink && backend === 'model' && !hookLimitReached
        ? Boolean(await this.checkpoints.findActiveBounded('conversation', input.conversationId, input.contextOwner))
        : false;
    if (strategy === AgentContextStrategy.COMPACTION || hookLimitReached || hasHookCheckpoint) {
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
    contextOwner: ContextSourceOwner;
    conversationId: UUID;
    history: MessageEntity[];
    durableHistory?: MessageEntity[];
    currentMessageId?: UUID;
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
    const storedActiveCheckpoint = await this.checkpoints.findActiveBounded('conversation', input.conversationId, input.contextOwner);
    let activeCheckpoint = this.usableCheckpoint(storedActiveCheckpoint, input.durableHistory);
    if (
      activeCheckpoint &&
      !input.durableHistory &&
      (await this.messagesRepository.hasSupersededMessages(
        input.conversationId,
        activeCheckpoint.sourceReferences.filter((reference) => reference.startsWith('message:')).map((reference) => reference.slice(8)),
      ))
    )
      activeCheckpoint = null;
    const backend = input.backend ?? 'model';
    const canonicalSource = activeCheckpoint
      ? input.history
      : this.canonicalHistory(
          input.history,
          input.durableHistory ?? (await this.messagesRepository.findCanonicalHistoryByConversationId(input.conversationId, input.contextOwner)),
          activeCheckpoint,
        );
    // The incoming request is persisted before this lazy canonical read and is
    // sent separately in currentPrompt; never replay it as historical context.
    const canonicalHistory = canonicalSource.filter((message) => message.id !== input.currentMessageId);
    if (backend === 'acp') return this.acpCompactionContext(canonicalHistory, activeCheckpoint);
    const limitTokens = contextCompactionThreshold(input.model?.contextWindow);
    const supportsBudgetEstimate = typeof this.historyWindow.estimatePromptTokens === 'function';
    if (limitTokens && supportsBudgetEstimate && this.contextTokenCount(input, canonicalHistory, activeCheckpoint) < limitTokens) {
      return this.acpCompactionContext(canonicalHistory, activeCheckpoint);
    }
    const limitState = await this.emitContextLimit(input, canonicalHistory, activeCheckpoint);
    const window = this.historyWindow.boundWithExclusions({
      ...this.requireModel({ ...input, history: canonicalHistory }),
      model: limitTokens ? ({ ...input.model, contextWindow: limitTokens } as ModelEntity) : this.requireModel(input).model,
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
      limitState,
    );

    // An empty limit Hook result is an explicit choice not to compress. Keep
    // the original context; provider budget validation can report the pressure
    // instead of silently invoking the separate manual compressor.
    if (limitState !== undefined && checkpoint?.id === activeCheckpoint?.id) return this.acpCompactionContext(canonicalHistory, activeCheckpoint);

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

  private contextTokenCount(
    input: { currentPrompt: ParsedUserPrompt[]; contextOverhead?: string[] },
    history: MessageEntity[],
    checkpoint: ContextCheckpointEntity | null,
  ): number {
    return (
      this.historyWindow.estimateMessagesTokens(history) +
      this.historyWindow.estimatePromptTokens(input.currentPrompt) +
      this.historyWindow.estimateTextTokens([...(input.contextOverhead ?? []), checkpoint?.summary ?? ''].join('\n'))
    );
  }

  private async emitContextLimit(
    input: {
      conversationId: UUID;
      model?: ModelEntity;
      currentPrompt: ParsedUserPrompt[];
      contextOverhead?: string[];
      projectId?: UUID | null;
      agentId?: UUID;
      userId?: UUID;
      generationRunId?: string;
    },
    history: MessageEntity[],
    checkpoint: ContextCheckpointEntity | null,
  ): Promise<Record<string, unknown> | undefined> {
    const limitTokens = contextCompactionThreshold(input.model?.contextWindow);
    if (!limitTokens || !input.projectId || !this.hookSink || typeof this.historyWindow.estimatePromptTokens !== 'function') return undefined;
    const tokenCount = this.contextTokenCount(input, history, checkpoint);
    if (tokenCount < limitTokens) return undefined;
    return this.hookSink.execute(
      {
        boundary: 'context',
        phase: 'before',
        eventName: 'context_limit_reached',
        operationKind: 'compression',
        operationId: `context-limit:${input.conversationId}`,
        runId: input.generationRunId,
        planRevision: 0,
        projectId: input.projectId,
        agentId: input.agentId,
        userId: input.userId,
      },
      {
        context: {
          tokenCount,
          limitTokens,
          contextWindow: input.model?.contextWindow,
          conversationId: input.conversationId,
          sourceText: JSON.stringify({
            contextUsage: { tokenCount, limitTokens, contextWindow: input.model?.contextWindow },
            conversationId: input.conversationId,
            previousSummary: checkpoint?.summary,
            history: history.map((message) => ({ role: message.role, content: message.content, input: message.input })),
            currentRequest: input.currentPrompt,
          }),
        },
      },
    );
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
    limitState?: Record<string, unknown>,
  ): Promise<ContextCheckpointEntity | null> {
    if (excluded.length === 0) return activeCheckpoint;
    // Baseline is read before queueing: a run that waited behind another applier must see that
    // applier's checkpoint as a state change and discard its own (now stale) result.
    const baselineId = await this.activeCheckpointId(conversationId);
    return this.serializeCompaction(conversationId, () =>
      this.applyCompaction(baselineId, conversationId, activeCheckpoint, excluded, backend, model, projectId, traceId, focusInstruction, scope, limitState),
    );
  }

  private async activeCheckpointId(conversationId: UUID): Promise<string | null | undefined> {
    if (typeof this.checkpoints.findActiveIdentity !== 'function') return undefined;
    return (await this.checkpoints.findActiveIdentity('conversation', conversationId))?.id ?? null;
  }

  private async serializeCompaction<T>(conversationId: UUID, work: () => Promise<T>): Promise<T> {
    const tails = PrepareConversationContextUseCase.compactionTails;
    const previous = tails.get(conversationId) ?? Promise.resolve();
    const run = previous.then(work, work);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    tails.set(conversationId, tail);
    try {
      return await run;
    } finally {
      if (tails.get(conversationId) === tail) tails.delete(conversationId);
    }
  }

  private async applyCompaction(
    baselineId: string | null | undefined,
    conversationId: UUID,
    activeCheckpoint: ContextCheckpointEntity | null,
    excluded: MessageEntity[],
    backend: 'model' | 'acp',
    model?: ModelEntity,
    projectId?: UUID | null,
    traceId?: string | null,
    focusInstruction?: string,
    scope?: CompactionScope,
    limitState?: Record<string, unknown>,
  ): Promise<ContextCheckpointEntity | null> {
    const event = this.compressionEvent(conversationId, projectId, scope);
    let state: Record<string, unknown> = {};
    const limitSelection = this.compressionSelection(limitState ?? {});
    if (limitState !== undefined && !limitSelection) return activeCheckpoint;
    let compressionPrompt: CompressionPrompt = limitSelection ?? {};
    try {
      if (event && limitState === undefined && !compressionPrompt.summary) {
        if (!scope?.generationRunId) await this.hookSink!.execute({ ...event, boundary: 'run', phase: 'before', trigger: 'manual' }, {});
        state = await this.hookSink!.execute(event, {
          context: {
            tokenCount: this.historyWindow.estimateMessagesTokens(excluded),
            conversationId,
            sourceText: this.compressionSource(activeCheckpoint, excluded, focusInstruction),
          },
        });
        const selected = this.compressionSelection(state);
        if (!selected) {
          if (projectId || backend !== 'model' || !model) {
            await this.hookSink!.execute({ ...event, phase: 'after' }, { context: state.context });
            return activeCheckpoint;
          }
        } else {
          compressionPrompt = selected;
        }
      } else if (this.hookSink && limitState === undefined && !compressionPrompt.summary) return activeCheckpoint;
      // Compare-and-swap: never apply a result computed against a checkpoint that is no longer active.
      if (baselineId !== undefined && (await this.activeCheckpointId(conversationId)) !== baselineId) {
        this.logger.warn({ conversationId, code: 'COMPACTION_STALE_STATE' }, 'Discarded compression result: active checkpoint changed during compaction');
        if (event) await this.hookSink!.execute({ ...event, phase: 'after' }, { context: state.context });
        return activeCheckpoint;
      }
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
    if (!this.hookSink || !this.hookContent) return null;
    return {
      boundary: 'context',
      phase: 'before',
      operationId: `compression:${conversationId}`,
      runId: scope?.generationRunId ?? `manual-compaction:${conversationId}`,
      planRevision: 0,
      userId: scope?.userId,
      projectId: projectId ?? undefined,
      agentId: scope?.agentId,
      operationKind: 'compression',
    };
  }

  private compressionSelection(state: Record<string, unknown>): CompressionPrompt | null {
    const context = state.context as { messages?: unknown; sourceText?: unknown } | undefined;
    const reference = context?.messages;
    if (typeof reference !== 'string') return null;
    const value = this.hookContent!.take(reference);
    const payload = decodeCompressionHookPayload(value);
    if (payload) {
      // Truncated output is never applied: no silent truncation of the derived context.
      if (payload.meta?.truncated === true) {
        this.logger.warn({ code: 'OUTPUT_TRUNCATED' }, 'Rejected truncated compression hook summary before checkpoint');
        return null;
      }
      const sourceTextChars = typeof context?.sourceText === 'string' ? context.sourceText.length : undefined;
      const validated = validateContextCompressionSummary(payload.summary, { sourceTextChars });
      if (!validated.ok) {
        this.logger.warn({ code: validated.code, message: validated.message }, 'Rejected compression hook summary before checkpoint');
        return null;
      }
      return { summary: validated.summary, ...(payload.meta ? { meta: { ...payload.meta } } : {}) };
    }
    return decodeCompressionHookSelection(value);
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
    compressionPrompt: CompressionPrompt;
  }): Promise<ContextCheckpointEntity | null> {
    const agentModel =
      !input.compressionPrompt.summary && input.backend === 'model' ? await this.resolveCompactionModel(input.model, input.conversationId) : null;
    return this.compactionService.compact({
      conversationId: input.conversationId,
      existingCheckpoint: input.activeCheckpoint,
      messages: input.excluded,
      agentModel,
      focusInstruction: input.focusInstruction,
      compressionSystemPrompt: input.compressionPrompt.systemPrompt,
      compressionTaskPrompt: input.compressionPrompt.taskPrompt,
      compressionSummary: input.compressionPrompt.summary,
      compressionMeta: input.compressionPrompt.meta,
      modelMetadata: this.compactionModelMetadata(input.backend, input.model),
      projectId: input.projectId,
      traceId: input.traceId,
    });
  }

  private compressionSource(checkpoint: ContextCheckpointEntity | null, messages: MessageEntity[], focusInstruction?: string): string {
    return [
      focusInstruction?.trim()
        ? `## Focus
${focusInstruction.trim()}`
        : '',
      checkpoint?.summary
        ? `## Previous summary
${checkpoint.summary}`
        : '',
      ...messages.map((message) => {
        const content = message.input ?? message.output ?? (typeof message.content === 'string' ? message.content : JSON.stringify(message.content));
        return `## ${message.role}
${content}`;
      }),
    ]
      .filter(Boolean)
      .join('\n\n');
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

  private async resolveCompactionModel(model: ModelEntity | undefined, conversationId: UUID): Promise<LanguageModel | null> {
    if (!model) return null;
    try {
      const instance = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
      return admittedLanguageModel(instance as object, {
        team: conversationId,
        provider: model.provider?.id ?? model.id,
        journal: admissionJournalFor(this.admissionDataSource),
      }) as LanguageModel;
    } catch (error) {
      this.logger.warn(`Failed to resolve model for compaction, using deterministic context fallback: ${error}`);
      return null;
    }
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      id: model.id,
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
    return 'x'.repeat(Math.ceil(COMPACTION_SUMMARY_RESERVE_TOKENS * 2.4));
  }

  private requireModel<T extends { model?: ModelEntity }>(input: T): Omit<T, 'model'> & { model: ModelEntity } {
    if (!input.model) throw new Error('MODEL_CONTEXT_WINDOW_REQUIRED');
    return input as Omit<T, 'model'> & { model: ModelEntity };
  }
}
