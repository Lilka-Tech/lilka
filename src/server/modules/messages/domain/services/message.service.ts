import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { UserSettingsService } from '@/server/modules/user-settings/domain/services/user-settings.service';
import { GenerateMessageStreamOptions } from '../../inbound/dtos/messages.dtos';
import { ParsedUserPrompt } from '../../outbound/types/ai-settings.type';
import { AiContract } from '../contracts/ai.contract';
import { MessageEntity } from '../entities/message.entity';
import { MessageMapper } from '../mappers/message.mapper';

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
    private readonly messageMapper: MessageMapper,
    private readonly aiContract: AiContract,
    private readonly userSettingsService: UserSettingsService,
  ) {}

  public async *generateStream(
    agent: AgentEntity,
    options: GenerateMessageStreamOptions,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const userSettings = await this.getUserSettings();

    const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(options.userPrompt);
    const history = await this.getMessageHistory(options.conversationId);

    await this.saveMessageEntity(parsedPrompt, options.conversationId);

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

    await this.saveAssistantResponse(options.conversationId, accumulatedText);

    return accumulatedText;
  }

  private async saveAssistantResponse(id: string, content: string): Promise<void> {
    await this.messageRepository.save(
      this.messageRepository.create({
        role: 'assistant',
        content,
        conversation: { id } as unknown as MessageEntity['conversation'],
      }),
    );
  }

  private async saveMessageEntity(
    prompt: ParsedUserPrompt[],
    conversationId: string,
  ): Promise<MessageEntity> {
    return await this.messageRepository.save(
      this.messageRepository.create({
        role: 'user',
        content: prompt.map((part) => (part.type === 'text' ? part.text : part.url)).join(' '),
        conversation: { id: conversationId } as unknown as MessageEntity['conversation'],
      }),
    );
  }

  private async getMessageHistory(conversationId: string): Promise<MessageEntity[]> {
    return await this.messageRepository.find({
      where: { conversation: { id: conversationId } },
      order: { createdAt: 'ASC' },
    });
  }

  private async getUserSettings() {
    return await this.userSettingsService.queryUserSettings();
  }

  private getModelFromAgent(agent: any) {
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
