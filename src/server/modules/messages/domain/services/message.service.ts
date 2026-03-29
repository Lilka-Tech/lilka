import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';
import { UserSettingsService } from '@/server/modules/user-settings/domain/services/user-settings.service';
import { AiContract } from '../contracts/ai.contract';
import { MessageEntity } from '../entities/message.entity';
import { MessageMapper } from '../mappers/message.mapper';
import { MessageHistoryService } from './message-history.service';

export interface GenerateMessageStreamOptions {
  userPrompt: string;
  conversationId: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
}

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepository: Repository<ConversationEntity>,
    private readonly messageMapper: MessageMapper,
    private readonly aiContract: AiContract,
    private readonly userSettingsService: UserSettingsService,
    private readonly historyService: MessageHistoryService,
  ) {}

  public async *generateStream(
    agent: AgentEntity,
    options: GenerateMessageStreamOptions,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const userSettings = await this.getUserSettings();

    const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(options.userPrompt);

    await this.historyService.ensureConversationExists(options.conversationId);

    const history = await this.historyService.getMessageHistory(options.conversationId);
    await this.historyService.saveUserPrompt(parsedPrompt, options.conversationId);

    const modelMessages = this.messageMapper.toModelMessages(parsedPrompt, history);

    const settings = this.messageMapper.mapGenerationSettings(agent, userSettings);
    const model = this.getModelFromAgent(agent);

    const resultStream = this.aiContract.generateStream({
      agent,
      settings,
      message: modelMessages,
      model,
    });

    const accumulatedText = yield* resultStream;

    await this.historyService.saveAssistantResponse(options.conversationId, accumulatedText);

    return accumulatedText;
  }

  private async getUserSettings() {
    return await this.userSettingsService.getOrCreateUserSettings();
  }

  private getModelFromAgent(agent: AgentEntity) {
    const model = agent.model;

    if (!model) throw new Error('Agent model not found');

    return model;
  }

  async updateMessage(input: {
    messageId: string;
    content: string;
  }): Promise<MessageEntity | null> {
    await this.messageRepository.update(input.messageId, {
      content: input.content,
    });

    return this.messageRepository.findOne({
      where: { id: input.messageId },
    });
  }

  async getMessagesByConversation(conversationId: string): Promise<MessageEntity[]> {
    return this.messageRepository.find({
      where: { conversation: { id: conversationId } },
      relations: ['toolCalls'],
      order: { createdAt: 'ASC' },
    });
  }
}
