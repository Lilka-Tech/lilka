import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import { CommandService } from '@/server/modules/commands/domain/services/command.service';
import { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { UserSettingsService } from '@/server/modules/user-settings/domain/services/user-settings.service';
import { AiContract } from '../contracts/ai.contract';
import { MessageEntity } from '../entities/message.entity';
import { MessageMapper } from '../mappers/message.mapper';
import { MessageHistoryService } from './message-history.service';
import type { StreamInput } from '../../inbound/dtos/stream.dtos';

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
    private readonly agentService: AgentService,
    private readonly commandService: CommandService,
    private readonly executionService: ExecutionService,
  ) {}

  public async *generateStream(
    input: StreamInput,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const agent = await this.agentService.queryAgentById(input.agentId);
    if (!agent) throw new Error(`Agent ${input.agentId} not found`);

    let userPrompt = input.userPrompt;

    if (input.commandId) {
      const command = await this.commandService.queryCommandById(input.commandId);
      if (command?.inputTemplate) {
        userPrompt = command.inputTemplate.includes('{{input}}')
          ? command.inputTemplate.replace('{{input}}', input.userPrompt)
          : `${command.inputTemplate}\n${input.userPrompt}`;
      }
    }

    const userSettings = await this.getUserSettings();
    const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(userPrompt);

    await this.historyService.ensureConversationExists(input.conversationId);
    const history = await this.historyService.getMessageHistory(input.conversationId);
    await this.historyService.saveUserPrompt(parsedPrompt, input.conversationId);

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

    await this.historyService.saveAssistantResponse(input.conversationId, accumulatedText);

    await this.executionService.createExecution({
      type: input.commandId ? 'command' : input.stepId ? 'step' : input.agencyId ? 'agency' : 'raw',
      agencyId: input.agencyId,
      stepId: input.stepId,
      commandId: input.commandId,
      input: userPrompt,
      output: accumulatedText,
    });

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
