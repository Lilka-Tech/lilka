import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { CommandContract } from '../contracts/command.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TaskContract } from '../contracts/task.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessageValidationService } from '../services/message.validation';
import { MessageHistoryService } from '../services/message-history.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { StreamInput } from '../types/stream-input.type';

@Injectable()
export class GenerateStreamUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    @Inject(UserSettingsContract) private readonly userSettingsService: UserSettingsContract,
    private readonly historyService: MessageHistoryService,
    @Inject(AgentContract) private readonly agentService: AgentContract,
    @Inject(CommandContract) private readonly commandService: CommandContract,
    @Inject(TaskContract) private readonly taskService: TaskContract,
    private readonly eventPublisher: EventPublisherContract,
    private readonly validationService: MessageValidationService,
    private readonly logger: PinoLogger,
  ) {}

  public async *execute(input: StreamInput): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown> {
    this.logger.info(`input=${JSON.stringify({ taskId: input.taskId, agentId: input.agentId })}`);
    try {
      const [task] = await this.taskService.findById(input.taskId);
      this.validationService.validateTaskExists(task, input.taskId);

      const [agent] = await this.agentService.queryAgentById(input.agentId);
      this.validationService.validateAgentExists(agent, input.agentId);

      const userPrompt = await this.applyCommandTemplate(task.commandId, input.userPrompt);

      const userSettings = await this.getUserSettings();
      const parsedPrompt = this.userPromptParser.parse(userPrompt);
      const model = this.validationService.validateAgentHasModel(agent);
      this.validationService.validateInputModalities(parsedPrompt, model);

      const history = await this.historyService.getMessageHistory(input.taskId);
      this.eventPublisher.publish('message.user-sent', {
        taskId: input.taskId,
        prompt: parsedPrompt,
      });

      const resultStream = this.aiContract.generateStream({
        agent,
        userSettings,
        parsedPrompt,
        history,
        model,
        context: input.context,
        taskId: input.taskId,
      });

      const accumulatedText = yield* resultStream;

      this.eventPublisher.publish('message.assistant-sent', {
        taskId: input.taskId,
        content: accumulatedText,
      });

      this.logger.info(`completed`);
      return accumulatedText;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async getUserSettings() {
    const [settings, error] = await this.userSettingsService.getOrCreateDefault();
    this.validationService.validateUserSettingsLoaded(settings, error);
    return settings;
  }

  private async applyCommandTemplate(commandId: string | null | undefined, rawUserPrompt: string): Promise<string> {
    if (!commandId) return rawUserPrompt;

    const [command] = await this.commandService.queryCommandById(commandId);
    const template = command?.inputTemplate;
    if (!template) return rawUserPrompt;

    return template.includes('{{input}}') ? template.replace('{{input}}', rawUserPrompt) : `${template}\n${rawUserPrompt}`;
  }
}
