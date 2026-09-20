import { Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { ConversationCompactionService } from '../services/conversation-compaction.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';

const COMPACTION_SUMMARY_RESERVE_TOKENS = 1600;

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
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly modelsRepository?: ModelsRepository,
  ) {}

  async compactNow(input: {
    conversationId: UUID;
    backend: 'model' | 'acp';
    model?: ModelEntity;
    projectId?: UUID | null;
    focusInstruction?: string;
    cognitivePolicy?: CognitivePolicy | null;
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
      input.cognitivePolicy,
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
  }): Promise<{ history: MessageEntity[]; conversationContext?: string; checkpoint?: ContextCheckpointEntity; checkpointCreated?: boolean }> {
    const backend = input.backend ?? 'model';
    const compression = await this.systemBehaviors?.resolve('context-compression', input.projectId);
    const strategy = compression?.enabled === false ? AgentContextStrategy.SLIDING_WINDOW : input.strategy;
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
  }): Promise<{ history: MessageEntity[]; conversationContext?: string; checkpoint?: ContextCheckpointEntity; checkpointCreated?: boolean }> {
    const storedActiveCheckpoint = await this.checkpoints.findActive('conversation', input.conversationId);
    const supersededIds = new Set(
      (input.durableHistory ?? [])
        .filter((message) => Boolean(message.supersededAt) || message.contextExclusionReason === 'superseded_by_revision')
        .map((message) => message.id),
    );
    const activeCheckpoint = storedActiveCheckpoint?.sourceReferences?.some(
      (reference) => reference.startsWith('message:') && supersededIds.has(reference.slice('message:'.length) as UUID),
    )
      ? null
      : storedActiveCheckpoint;
    const backend = input.backend ?? 'model';
    const canonicalHistory = activeCheckpoint
      ? input.history
      : (input.durableHistory ?? input.history).filter((message) => !message.supersededAt && message.contextExclusionReason !== 'superseded_by_revision');
    if (backend === 'acp') {
      const compactedMessageIds = new Set(
        (activeCheckpoint?.sourceReferences ?? [])
          .filter((reference) => reference.startsWith('message:'))
          .map((reference) => reference.slice('message:'.length)),
      );
      return {
        history: canonicalHistory.filter((message) => !compactedMessageIds.has(message.id)),
        conversationContext: activeCheckpoint?.summary ? this.formatConversationContext(activeCheckpoint.summary) : undefined,
        checkpoint: activeCheckpoint ?? undefined,
        checkpointCreated: false,
      };
    }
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
    );

    await this.messagesRepository.markMessagesExcludedFromContext(
      window.excluded.map((message) => message.id),
      AgentContextStrategy.COMPACTION,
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

  private async updateCompaction(
    conversationId: UUID,
    activeCheckpoint: ContextCheckpointEntity | null,
    excluded: MessageEntity[],
    backend: 'model' | 'acp',
    model?: ModelEntity,
    projectId?: UUID | null,
    traceId?: string | null,
    focusInstruction?: string,
    cognitivePolicy?: CognitivePolicy | null,
  ): Promise<ContextCheckpointEntity | null> {
    if (excluded.length === 0) return activeCheckpoint;

    // Manual compaction can run outside the Agent's execution scope. An explicit
    // policy does not authorize a background model, so keep the existing
    // deterministic compaction path without resolving either inference source.
    const deterministic = cognitivePolicy != null;
    const agentModel = !deterministic && backend === 'model' ? await this.resolveCompactionModel(model) : null;

    // Context-compression is agent-less: its system/task prompt and optional model override live in
    // the project's behavior settings. When a behavior model is configured, it takes precedence over
    // the conversation's agent model; otherwise we fall back to the agent model.
    let behaviorModel: LanguageModel | null = null;
    let behaviorSystemPrompt: string | undefined;
    let behaviorTaskPrompt: string | undefined;
    try {
      const behavior = await this.systemBehaviors?.resolve('context-compression', projectId);
      if (behavior) {
        behaviorSystemPrompt = behavior.prompts.systemPrompt ?? behavior.prompts.conversation;
        behaviorTaskPrompt = behavior.prompts.taskPrompt;
        const behaviorModelId = behavior.prompts.modelId;
        if (!deterministic && behaviorModelId && this.modelsRepository) {
          const configured = await this.modelsRepository.findById(behaviorModelId);
          behaviorModel = await this.resolveCompactionModel(configured ?? undefined);
        }
      }
    } catch (error) {
      this.logger.warn(`Failed to resolve context-compression behavior model, using agent model: ${error}`);
    }

    return this.compactionService.compact({
      conversationId,
      existingCheckpoint: activeCheckpoint,
      messages: excluded,
      agentModel: behaviorModel ?? agentModel,
      compressionSystemPrompt: behaviorSystemPrompt,
      compressionTaskPrompt: behaviorTaskPrompt,
      focusInstruction,
      modelMetadata: this.compactionModelMetadata(backend, model, deterministic),
      projectId,
      traceId,
    });
  }

  private compactionModelMetadata(backend: 'model' | 'acp', model: ModelEntity | undefined, deterministic: boolean): Record<string, unknown> {
    const inference = deterministic
      ? { modelId: null, modelName: null, provider: null, cognitivePolicySource: 'explicit', compactionMode: 'deterministic' }
      : { modelId: model?.id ?? null, modelName: model?.name ?? null, provider: model?.provider?.name ?? 'ACP' };
    return { backend, ...inference, contextWindow: model?.contextWindow ?? null };
  }

  private async resolveCompactionModel(model?: ModelEntity): Promise<LanguageModel | null> {
    if (!model || isSystem2Forbidden()) return null;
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
