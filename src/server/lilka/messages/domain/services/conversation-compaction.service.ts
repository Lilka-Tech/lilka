import { Injectable } from '@nestjs/common';
import { generateText, type LanguageModel } from 'ai';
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
    agentModel?: LanguageModel | null;
  }): Promise<ConversationCompactionEntity | null> {
    if (input.messages.length === 0) return input.existingCompaction;

    this.logger.info(
      `Compacting conversation context: ${JSON.stringify({
        conversationId: input.conversationId,
        existing: Boolean(input.existingCompaction),
        messages: input.messages.length,
        usingAgentModel: Boolean(input.agentModel),
      })}`,
    );

    const summary = await this.generateSummary(input.existingCompaction?.summary ?? null, input.messages, input.agentModel ?? null);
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

  private async generateSummary(existingSummary: string | null, messages: MessageEntity[], agentModel: LanguageModel | null): Promise<string> {
    const userPrompt = this.buildPrompt(existingSummary, messages);

    if (agentModel) {
      try {
        const result = await generateText({
          model: agentModel,
          messages: [{ role: 'user', content: userPrompt }],
          maxTokens: SUMMARY_MAX_OUTPUT_TOKENS,
          temperature: 0.2,
        });
        const trimmed = result.text.trim();
        if (trimmed.length > 0) return trimmed;
      } catch (error) {
        this.logger.warn(`Conversation compaction with agent model failed, falling back: ${error}`);
      }
    }

    const config = await this.managementConfig.query();

    if (!config) {
      this.logger.warn('Conversation compaction skipped AI summary because Memory Manager has no configured model');
      return this.fallbackSummary(existingSummary, messages);
    }

    try {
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
    } catch (error) {
      this.logger.error(`Conversation compaction with Memory Manager also failed: ${error}`);
      return this.fallbackSummary(existingSummary, messages);
    }
  }

  private buildPrompt(existingSummary: string | null, messages: MessageEntity[]): string {
    return [
      'You are now performing a CONTEXT CHECKPOINT COMPACTION. Tools access is disabled for the duration of the compaction. Output nothing but the summary handoff contents.',
      '',
      'Write an executive summary handoff for the next LLM to continue seamlessly in your place. It will inherit the exact runtime state but will be unaware of it. It will forget all prior communication, including your own responses to the user!',
      '',
      'In the PREVIOUSLY section, include:',
      '- Timeline overview of the communication, major turns, and key decisions.',
      '- Work completed, including outcomes/evidence when available.',
      '- Reasoning/tradeoffs behind the chosen approach.',
      '- Key insights/findings and guiding feedback.',
      '- Important context that constrains correctness.',
      '',
      'In the CURRENT TASK section, include:',
      '- Current objective and the exact state and status of progress.',
      '- What has been done and what still remains (immediate next steps).',
      '- State snapshot (current task only; copy delicate information verbatim):',
      '  - file paths, symbols, exact commands executed, error messages',
      '  - tool call results that inform the next step',
      '  - critical artifacts needed to continue safely',
      '  - immediate re-validation checks to run on resume if state may be stale',
      '- If there is nothing left to do, indicate that clearly.',
      '',
      'Rules:',
      '- Prefer qualified references such as file:line-range.',
      '- Critical or delicate information (e.g., exact commands/errors, file paths, decisions) should be copied verbatim.',
      '- Do not invent facts. If there is a conflict, preserve the most recent version.',
      '- If you yourself began from such a summary, integrate any still-relevant parts.',
      '- Title it CONTEXT CHECKPOINT SUMMARY. Maximize information density; zero filler.',
      '',
      existingSummary ? `## Previous compaction summary (integrate still-relevant parts)\n${existingSummary}` : '',
      `## Messages to incorporate into the new summary\n${this.formatMessages(messages)}`,
    ]
      .filter(Boolean)
      .join('\n\n');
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
