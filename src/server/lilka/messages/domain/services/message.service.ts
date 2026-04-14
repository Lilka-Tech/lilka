import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { TaskServiceContract } from '@/server/lilka/tasks/domain/contracts/task-service.contract';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { CommandContract } from '../contracts/command.contract';
import { MessageMapperContract } from '../contracts/message-mapper.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessageEntity } from '../entities/message.entity';
import { MediaTypeHelper } from '../helpers/media-type.helper';
import { MessagesRepository } from '../repositories/messages.repository';
import type { ParsedUserPrompt } from '../types/parsed-user-prompt.type';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { StreamInput } from '../types/stream-input.type';
import { MessageHistoryService } from './message-history.service';

@Injectable()
export class MessageService {
  private readonly logger = new Logger(MessageService.name);

  constructor(
    private readonly messagesRepository: MessagesRepository,
    @Inject(MessageMapperContract) private readonly messageMapper: MessageMapperContract,
    private readonly aiContract: AiContract,
    @Inject(UserSettingsContract) private readonly userSettingsService: UserSettingsContract,
    private readonly historyService: MessageHistoryService,
    @Inject(AgentContract) private readonly agentService: AgentContract,
    @Inject(CommandContract) private readonly commandService: CommandContract,
    @Inject(TaskServiceContract) private readonly taskService: TaskServiceContract,
    private readonly mediaTypeHelper: MediaTypeHelper,
  ) {}

  public async *generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  > {
    this.logger.log(`Generating stream for task: ${input.taskId}`);
    const [task, taskErr] = await this.taskService.findById(input.taskId);
    if (taskErr || !task) throw new Error(`Task ${input.taskId} not found`);

    const [agent, agentErr] = await this.agentService.queryAgentById(input.agentId);
    if (agentErr || !agent) throw new Error(`Agent ${input.agentId} not found`);

    const userPrompt = await this.applyCommandTemplate(task.commandId, input.userPrompt);

    const userSettings = await this.getUserSettings();
    const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(userPrompt);
    const model = this.getModelFromAgent(agent);
    this.validateInputModalities(parsedPrompt, model);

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
    const [settings, error] = await this.userSettingsService.getOrCreateDefault();
    if (error || !settings) {
      throw error ?? new Error('Failed to load user settings');
    }
    return settings;
  }

  private async applyCommandTemplate(
    commandId: string | null | undefined,
    rawUserPrompt: string,
  ): Promise<string> {
    if (!commandId) return rawUserPrompt;

    const [command] = await this.commandService.queryCommandById(commandId);
    const template = command?.inputTemplate;
    if (!template) return rawUserPrompt;

    return template.includes('{{input}}')
      ? template.replace('{{input}}', rawUserPrompt)
      : `${template}\n${rawUserPrompt}`;
  }

  private getModelFromAgent(agent: any) {
    const model = agent.model;
    if (!model) throw new Error('Agent model not found');
    return model;
  }

  private validateInputModalities(
    parts: ParsedUserPrompt[],
    model: { inputModalities?: string[] },
  ): void {
    const inputModalities = model.inputModalities;
    if (!inputModalities) return;

    for (const part of parts) {
      if (part.type !== 'file') continue;
      const requiredModality = this.mediaTypeHelper.toModality(part.mediaType);
      if (requiredModality && !inputModalities.includes(requiredModality)) {
        throw new Error(
          `Este agente não suporta ${requiredModality} como input. Modalidades suportadas: ${inputModalities.join(', ')}`,
        );
      }
    }
  }

  async updateMessage(input: {
    messageId: string;
    content: string;
  }): Promise<MessageEntity | null> {
    await this.messagesRepository.updateMessageContent(input.messageId, input.content);
    return this.messagesRepository.findById(input.messageId);
  }

  async getMessagesByTask(taskId: string): Promise<MessageEntity[]> {
    return this.historyService.getMessageHistory(taskId);
  }
}
