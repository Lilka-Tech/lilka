import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';

export interface TitleGenerationContext {
  conversationId: UUID;
  agentId: UUID;
  userPrompt: string;
  messageCount: number;
  isTask: boolean;
  userSettings?: UserSettingsEntity;
  abortSignal?: AbortSignal;
}

@Injectable()
export class ConversationTitleService {
  constructor(
    private readonly aiContract: AiContract,
    private readonly agentService: AgentContract,
    private readonly userSettingsService: UserSettingsContract,
    private readonly conversationService: ConversationContract,
    @InjectPinoLogger(ConversationTitleService.name)
    private readonly logger: PinoLogger,
  ) {}

  async generateAndUpdate(input: TitleGenerationContext): Promise<string | null> {
    this.logger.info(
      `input=${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, promptLength: input.userPrompt.length, messageCount: input.messageCount, isTask: input.isTask })}`,
    );
    try {
      const userSettings = input.userSettings ?? (await this.userSettingsService.getOrCreateDefault());

      if (!this.shouldGenerateTitle(userSettings, input.messageCount, input.isTask)) {
        this.logger.info(`skipped=${JSON.stringify({ conversationId: input.conversationId, reason: 'settings' })}`);
        return null;
      }

      const agent = await this.agentService.queryAgentById(input.agentId);
      if (!agent.model) return null;

      const title = await this.aiContract.generateConversationTitle({
        agent,
        userSettings,
        model: agent.model,
        userPrompt: input.userPrompt,
        abortSignal: input.abortSignal,
      });
      if (!title) {
        this.logger.debug(`completed=${JSON.stringify({ conversationId: input.conversationId, updated: false })}`);
        return null;
      }
      await this.conversationService.updateTitle(input.conversationId, title);
      this.logger.debug(`completed=${JSON.stringify({ conversationId: input.conversationId, updated: true, titleLength: title.length })}`);
      return title;
    } catch (error) {
      this.logger.warn(`failed=${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`);
      return null;
    }
  }

  shouldGenerateTitle(settings: UserSettingsEntity, messageCount: number, isTask: boolean): boolean {
    const enabled = isTask ? (settings.taskTitleEnabled ?? true) : (settings.chatTitleEnabled ?? true);
    if (!enabled) return false;

    const triggerMessage = isTask ? (settings.taskTitleTriggerMessage ?? 1) : (settings.chatTitleTriggerMessage ?? 1);
    const regenerateEvery = isTask ? (settings.taskTitleRegenerateEvery ?? null) : (settings.chatTitleRegenerateEvery ?? null);

    // Generate on the trigger message
    if (messageCount === triggerMessage) return true;

    // Periodic regeneration: generate when messageCount is past the trigger
    // and aligns with the regeneration interval
    if (regenerateEvery && messageCount > triggerMessage && (messageCount - triggerMessage) % regenerateEvery === 0) {
      return true;
    }

    return false;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
