import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';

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

  async generateAndUpdate(input: { conversationId: UUID; agentId: UUID; userPrompt: string; abortSignal?: AbortSignal }): Promise<string | null> {
    this.logger.info(`input=${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, promptLength: input.userPrompt.length })}`);
    try {
      const agent = await this.agentService.queryAgentById(input.agentId);
      if (!agent.model) return null;
      const userSettings = await this.userSettingsService.getOrCreateDefault();
      const title = await this.aiContract.generateConversationTitle({
        agent,
        userSettings,
        model: agent.model,
        userPrompt: input.userPrompt,
        abortSignal: input.abortSignal,
      });
      if (!title) {
        this.logger.info(`completed=${JSON.stringify({ conversationId: input.conversationId, updated: false })}`);
        return null;
      }
      await this.conversationService.updateTitle(input.conversationId, title);
      this.logger.info(`completed=${JSON.stringify({ conversationId: input.conversationId, updated: true, titleLength: title.length })}`);
      return title;
    } catch (error) {
      this.logger.warn(`failed=${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`);
      return null;
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
