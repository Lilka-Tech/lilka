import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MemoryManagementAiContract, MemoryManagementConfigContract } from '@/server/lilka/memories/domain/contracts/memory-management-ai.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationCompactionEntity } from '../entities/conversation-compaction.entity';
import type { MessageEntity } from '../entities/message.entity';
import { ConversationCompactionRepository } from '../repositories/conversation-compaction.repository';
import { ConversationHistoryWindowService } from './conversation-history-window.service';

const SUMMARY_MAX_OUTPUT_TOKENS = 1600;
const FALLBACK_SUMMARY_MAX_CHARS = 6000;

@Injectable()
export class ConversationCompactionService {
  constructor(
    private readonly repository: ConversationCompactionRepository,
    private readonly managementConfig: MemoryManagementConfigContract,
    private readonly managementAi: MemoryManagementAiContract,
    private readonly historyWindow: ConversationHistoryWindowService,
    @InjectPinoLogger(ConversationCompactionService.name)
    private readonly logger: PinoLogger,
  ) {}

  async compact(input: {
    conversationId: UUID;
    existingCompaction: ConversationCompactionEntity | null;
    messages: MessageEntity[];
  }): Promise<ConversationCompactionEntity | null> {
    if (input.messages.length === 0) return input.existingCompaction;

    this.logger.info(
      `Compacting conversation context: ${JSON.stringify({
        conversationId: input.conversationId,
        existing: Boolean(input.existingCompaction),
        messages: input.messages.length,
      })}`,
    );

    const summary = await this.generateSummary(input.existingCompaction?.summary ?? null, input.messages);
    const sourceTokens = this.historyWindow.estimateMessagesTokens(input.messages);
    const compaction = await this.repository.upsertActive({
      conversationId: input.conversationId,
      summary,
      coveredUntilMessageId: input.messages.at(-1)?.id ?? input.existingCompaction?.coveredUntilMessageId ?? null,
      sourceMessageCount: (input.existingCompaction?.sourceMessageCount ?? 0) + input.messages.length,
      sourceTokenEstimate: (input.existingCompaction?.sourceTokenEstimate ?? 0) + sourceTokens,
      summaryTokenEstimate: this.historyWindow.estimateTextTokens(summary),
    });

    this.logger.info(`Compacted conversation context ${compaction.id}: summaryTokens=${compaction.summaryTokenEstimate}`);
    return compaction;
  }

  private async generateSummary(existingSummary: string | null, messages: MessageEntity[]): Promise<string> {
    const config = await this.managementConfig.query();
    const userPrompt = this.buildPrompt(existingSummary, messages);

    if (!config) {
      this.logger.warn('Conversation compaction skipped AI summary because Memory Manager has no configured model');
      return this.fallbackSummary(existingSummary, messages);
    }

    const summary = await this.managementAi.generateText({
      config: {
        ...config,
        temperature: 0.2,
      },
      userPrompt,
      maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
    });

    const trimmed = summary.trim();
    return trimmed.length > 0 ? trimmed : this.fallbackSummary(existingSummary, messages);
  }

  private buildPrompt(existingSummary: string | null, messages: MessageEntity[]): string {
    return [
      'Atualize o resumo compactado desta conversa do Lilka.',
      'Preserve decisões, objetivos, restrições, nomes de arquivos, comandos, erros, validações, preferências explícitas do usuário e o estado atual do trabalho.',
      'Remova cumprimentos, repetição, texto transitório e detalhes que não ajudam continuidade.',
      'Não invente fatos. Se houver conflito, preserve a versão mais recente e diga que ela substitui a anterior.',
      'Responda apenas com o resumo compactado em Markdown curto e denso.',
      existingSummary ? `## Resumo compactado anterior\n${existingSummary}` : '## Resumo compactado anterior\nNenhum.',
      `## Novas mensagens a incorporar\n${this.formatMessages(messages)}`,
    ].join('\n\n');
  }

  private fallbackSummary(existingSummary: string | null, messages: MessageEntity[]): string {
    const text = [existingSummary ? `Resumo anterior:\n${existingSummary}` : null, `Trecho compactado:\n${this.formatMessages(messages)}`]
      .filter(Boolean)
      .join('\n\n')
      .trim();
    if (text.length <= FALLBACK_SUMMARY_MAX_CHARS) return text;
    return text.slice(text.length - FALLBACK_SUMMARY_MAX_CHARS).trim();
  }

  private formatMessages(messages: MessageEntity[]): string {
    return messages
      .map((message) => {
        const content = message.input ?? message.output ?? (typeof message.content === 'string' ? message.content : JSON.stringify(message.content));
        return `### ${message.role} ${message.createdAt.toISOString()}\n${content}`;
      })
      .join('\n\n');
  }
}
