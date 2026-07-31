import { Injectable } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/domain/services/context-checkpoint.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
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
  ) {}

  async execute(input: {
    conversationId: UUID;
    strategy: AgentContextStrategy;
    history: MessageEntity[];
    currentPrompt: ParsedUserPrompt[];
    model: ModelEntity;
    contextOverhead?: string[];
  }): Promise<{ history: MessageEntity[]; conversationContext?: string }> {
    this.logger.info(`Preparing conversation context: ${JSON.stringify({ conversationId: input.conversationId, strategy: input.strategy })}`);

    if (input.strategy === AgentContextStrategy.COMPACTION) {
      return this.prepareCompactionContext(input);
    }

    const window = this.historyWindow.boundWithExclusions(input);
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
    currentPrompt: ParsedUserPrompt[];
    model: ModelEntity;
    contextOverhead?: string[];
  }): Promise<{ history: MessageEntity[]; conversationContext?: string }> {
    const activeCheckpoint = await this.checkpoints.findActive('conversation', input.conversationId);
    const window = this.historyWindow.boundWithExclusions({
      ...input,
      contextOverhead: [...(input.contextOverhead ?? []), activeCheckpoint?.summary ?? '', this.summaryReserve()],
    });
    const checkpoint = await this.updateCompaction(input.conversationId, activeCheckpoint, window.excluded, input.model);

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
    };
  }

  private async updateCompaction(
    conversationId: UUID,
    activeCheckpoint: ContextCheckpointEntity | null,
    excluded: MessageEntity[],
    model: ModelEntity,
  ): Promise<ContextCheckpointEntity | null> {
    if (excluded.length === 0) return activeCheckpoint;

    let agentModel: LanguageModel | null = null;
    try {
      agentModel = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    } catch (error) {
      this.logger.warn(`Failed to resolve agent model for compaction, falling back to Memory Manager: ${error}`);
    }

    return this.compactionService.compact({
      conversationId,
      existingCheckpoint: activeCheckpoint,
      messages: excluded,
      agentModel,
      modelMetadata: {
        modelId: model.id,
        modelName: model.name,
        provider: model.provider?.name ?? null,
        contextWindow: model.contextWindow ?? null,
      },
    });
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
    return [
      '# Resumo compactado da conversa',
      'Este resumo substitui mensagens antigas que ja sairam da janela de contexto. Mensagens recentes enviadas abaixo prevalecem em caso de conflito.',
      summary,
    ].join('\n\n');
  }

  private summaryReserve(): string {
    return 'x'.repeat(COMPACTION_SUMMARY_RESERVE_TOKENS * 4);
  }
}
