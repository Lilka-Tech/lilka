import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';
import type { AppStreamToolApprovalRequest } from '../types/stream-events';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { AgentService } from '@/server/modules/lilka/agents/domain/services/agent.service';
import { CommandService } from '@/server/modules/lilka/commands/domain/services/command.service';
import { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';
import { UserSettingsService } from '@/server/modules/lilka/user-settings/domain/services/user-settings.service';
import { AiContract } from '../contracts/ai.contract';
import { MessageEntity } from '../entities/message.entity';
import { MessageMapper } from '../mappers/message.mapper';
import { MessageHistoryService } from './message-history.service';
import type { StreamInput } from '../../inbound/dtos/stream.dtos';
import type { ParsedUserPrompt } from '../../outbound/types/ai-settings.type';
import { mediaTypeToModality } from '../helpers/media-type-to-modality';

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
    @InjectRepository(TaskEntity)
    private readonly taskRepository: Repository<TaskEntity>,
    private readonly messageMapper: MessageMapper,
    private readonly aiContract: AiContract,
    private readonly userSettingsService: UserSettingsService,
    private readonly historyService: MessageHistoryService,
    private readonly agentService: AgentService,
    private readonly commandService: CommandService,
  ) {}

  public async *generateStream(
    input: StreamInput,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown> {
    const task = await this.taskRepository.findOne({ where: { id: input.taskId } });
    if (!task) throw new Error(`Task ${input.taskId} not found`);

    const agent = await this.agentService.queryAgentById(input.agentId);
    if (!agent) throw new Error(`Agent ${input.agentId} not found`);

    let userPrompt = input.userPrompt;

    if (task.commandId) {
      const command = await this.commandService.queryCommandById(task.commandId);
      if (command?.inputTemplate) {
        userPrompt = command.inputTemplate.includes('{{input}}')
          ? command.inputTemplate.replace('{{input}}', input.userPrompt)
          : `${command.inputTemplate}\n${input.userPrompt}`;
      }
    }

    const userSettings = await this.getUserSettings();
    const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(userPrompt);
    const model = this.getModelFromAgent(agent);
    validateInputModalities(parsedPrompt, model);

    const history = await this.historyService.getMessageHistory(input.taskId);
    await this.historyService.saveUserPrompt(parsedPrompt, input.taskId);

    const modelMessages = this.messageMapper.toModelMessages(parsedPrompt, history);
    const settings = this.messageMapper.mapGenerationSettings(agent, userSettings);

    const resultStream = this.aiContract.generateStream({
      agent,
      settings,
      message: modelMessages,
      model,
      context: input.context,
      taskId: input.taskId,
    });

    const accumulatedText = yield* resultStream;

    await this.historyService.saveAssistantResponse(input.taskId, accumulatedText);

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

  async getMessagesByTask(taskId: string): Promise<MessageEntity[]> {
    return this.messageRepository.find({
      where: { task: { id: taskId } },
      order: { createdAt: 'ASC' },
    });
  }
}

export function validateInputModalities(
  parts: ParsedUserPrompt[],
  model: { inputModalities?: string[] },
): void {
  const inputModalities = model.inputModalities;
  if (!inputModalities) return;

  for (const part of parts) {
    if (part.type !== 'file') continue;
    const requiredModality = mediaTypeToModality(part.mediaType);
    if (requiredModality && !inputModalities.includes(requiredModality)) {
      throw new Error(
        `Este agente não suporta ${requiredModality} como input. Modalidades suportadas: ${inputModalities.join(', ')}`,
      );
    }
  }
}
