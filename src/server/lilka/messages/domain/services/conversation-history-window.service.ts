import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../entities/message.entity';
import { formatMessageForHistoryBudget } from './message-history-context.service';

type BoundHistoryInput = {
  history: MessageEntity[];
  currentPrompt: ParsedUserPrompt[];
  model: ModelEntity;
  contextOverhead?: string[];
};

@Injectable()
export class ConversationHistoryWindowService {
  constructor(
    private readonly env: EnvAdapter,
    @InjectPinoLogger(ConversationHistoryWindowService.name)
    private readonly logger: PinoLogger,
  ) {}

  bound(input: BoundHistoryInput): MessageEntity[] {
    return this.boundWithExclusions(input).history;
  }

  boundByCount(history: MessageEntity[]): { history: MessageEntity[]; excluded: MessageEntity[] } {
    const maxMessages = this.env.lilkaAiHistoryMaxMessages;
    if (maxMessages <= 0) return { history: [], excluded: history };
    return {
      history: history.slice(-maxMessages),
      excluded: history.slice(0, Math.max(0, history.length - maxMessages)),
    };
  }

  boundWithExclusions(input: BoundHistoryInput): { history: MessageEntity[]; excluded: MessageEntity[] } {
    const maxMessages = this.env.lilkaAiHistoryMaxMessages;
    const countWindow = maxMessages <= 0 ? [] : input.history.slice(-maxMessages);
    const countExcluded = maxMessages <= 0 ? input.history : input.history.slice(0, Math.max(0, input.history.length - maxMessages));
    const tokenWindow = this.boundByModelContext(countWindow, input);
    const tokenExcluded = countWindow.slice(0, Math.max(0, countWindow.length - tokenWindow.length));
    const excludedById = new Map([...countExcluded, ...tokenExcluded].map((message) => [message.id, message]));

    this.logger.info(
      `Bound conversation history: ${JSON.stringify({
        loaded: input.history.length,
        maxMessages,
        afterCountLimit: countWindow.length,
        afterModelLimit: tokenWindow.length,
        contextWindow: input.model.contextWindow ?? null,
      })}`,
    );

    return { history: tokenWindow, excluded: [...excludedById.values()] };
  }

  private boundByModelContext(history: MessageEntity[], input: BoundHistoryInput): MessageEntity[] {
    if (!input.model.contextWindow || input.model.contextWindow <= 0) return history;

    const currentPromptTokens = this.estimatePromptTokens(input.currentPrompt);
    const reserveTokens = this.env.lilkaAiHistoryContextReserveTokens;
    const contextOverheadTokens = this.estimateTextTokens((input.contextOverhead ?? []).filter(Boolean).join('\n'));
    const historyBudget = input.model.contextWindow - currentPromptTokens - contextOverheadTokens - reserveTokens;

    if (historyBudget <= 0) return [];

    const selected: MessageEntity[] = [];
    let selectedTokens = 0;

    for (const message of [...history].reverse()) {
      const messageTokens = this.estimateMessageTokens(message);
      if (selectedTokens + messageTokens > historyBudget) break;
      selectedTokens += messageTokens;
      selected.push(message);
    }

    return selected.reverse();
  }

  private estimatePromptTokens(prompt: ParsedUserPrompt[]): number {
    return this.estimateTextTokens(
      prompt
        .map((part) => {
          if (part.type === 'text') return part.text;
          return [part.name, part.url, part.path, part.mediaType, part.textPreview].filter(Boolean).join('\n');
        })
        .join('\n'),
    );
  }

  estimateMessagesTokens(messages: MessageEntity[]): number {
    return messages.reduce((total, message) => total + this.estimateMessageTokens(message), 0);
  }

  estimateTextTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  private estimateMessageTokens(message: MessageEntity): number {
    return this.estimateTextTokens(formatMessageForHistoryBudget(message));
  }
}
