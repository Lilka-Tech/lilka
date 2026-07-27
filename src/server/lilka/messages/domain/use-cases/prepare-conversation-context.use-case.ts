import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationCompactionEntity } from '../entities/conversation-compaction.entity';
import type { MessageEntity } from '../entities/message.entity';
import { ConversationCompactionRepository } from '../repositories/conversation-compaction.repository';
import { MessagesRepository } from '../repositories/messages.repository';
import { ConversationCompactionService } from '../services/conversation-compaction.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';

const COMPACTION_SUMMARY_RESERVE_TOKENS = 1600;

@Injectable()
export class PrepareConversationContextUseCase {
  constructor(
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly messagesRepository: MessagesRepository,
    private readonly compactionRepository: ConversationCompactionRepository,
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
    const activeCompaction = await this.compactionRepository.findActiveByConversationId(input.conversationId);
    const window = this.historyWindow.boundWithExclusions({
      ...input,
      contextOverhead: [...(input.contextOverhead ?? []), activeCompaction?.summary ?? '', this.summaryReserve()],
    });
    const compaction = await this.updateCompaction(input.conversationId, activeCompaction, window.excluded, input.model);

    await this.messagesRepository.markMessagesExcludedFromContext(
      window.excluded.map((message) => message.id),
      AgentContextStrategy.COMPACTION,
    );

    this.logger.info(
      `Prepared compaction context: ${JSON.stringify({
        conversationId: input.conversationId,
        retained: window.history.length,
        compacted: window.excluded.length,
        hasSummary: Boolean(compaction?.summary),
      })}`,
    );

    return {
      history: window.history,
      conversationContext: compaction?.summary ? this.formatConversationContext(compaction) : undefined,
    };
  }

  private async updateCompaction(
    conversationId: UUID,
    activeCompaction: ConversationCompactionEntity | null,
    excluded: MessageEntity[],
    model: ModelEntity,
  ): Promise<ConversationCompactionEntity | null> {
    if (excluded.length === 0) return activeCompaction;

    let agentModel = null;
    try {
      agentModel = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    } catch (error) {
      this.logger.warn(`Failed to resolve agent model for compaction, falling back to Memory Manager: ${error}`);
    }

    return this.compactionService.compact({ conversationId, existingCompaction: activeCompaction, messages: excluded, agentModel });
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

  private formatConversationContext(compaction: ConversationCompactionEntity): string {
    return [
      '# Resumo compactado da conversa',
      'Este resumo substitui mensagens antigas que ja sairam da janela de contexto. Mensagens recentes enviadas abaixo prevalecem em caso de conflito.',
      compaction.summary,
    ].join('\n\n');
  }

  private summaryReserve(): string {
    return 'x'.repeat(COMPACTION_SUMMARY_RESERVE_TOKENS * 4);
  }
}
