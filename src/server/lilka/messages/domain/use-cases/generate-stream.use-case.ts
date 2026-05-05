import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { MessagePersistenceContract } from '../contracts/message-persistence.contract';
import { TaskContract } from '../contracts/task.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import type { StreamInput, SubagentStreamEvent } from '../dtos/messages.dto';
import { MessagesRepository } from '../repositories/messages.repository';
import { MessageValidationService } from '../services/message.validation';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';

@Injectable()
export class GenerateStreamUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly taskService: TaskContract,
    private readonly messagePersistence: MessagePersistenceContract,
    private readonly validationService: MessageValidationService,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly taskAbortRegistry: TaskAbortRegistryService,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(input: StreamInput): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent, string, unknown> {
    this.logger.info(`input=${JSON.stringify({ taskId: input.taskId, agentId: input.agentId })}`);
    const abortSignal = input.abortSignal ?? this.taskAbortRegistry.getSignal(input.taskId);

    let resultStream: AsyncGenerator<DomainStreamChunk | SubagentStreamEvent, string, unknown> | undefined;

    try {
      const [task] = await this.taskService.findById(input.taskId);
      this.validationService.validateTaskExists(task, input.taskId);

      const [agent] = await this.agentService.queryAgentById(input.agentId);
      this.validationService.validateAgentExists(agent, input.agentId);

      const resolvedPrompt = await this.promptDirectiveResolver.resolve(input.userPrompt, task.commandId);

      const userSettings = await this.getUserSettings();
      const parsedPrompt = [
        ...(input.content ? this.parseContentParts(input.content, resolvedPrompt.prompt) : this.userPromptParser.parse(resolvedPrompt.prompt)),
        ...resolvedPrompt.parts,
      ];
      const model = this.validationService.validateAgentHasModel(agent);
      this.validationService.validateInputModalities(parsedPrompt, model);
      const agentWithSkillDescriptions = this.promptDirectiveResolver.withAgentSkillDescriptions(agent);

      const historyAll = await this.messagesRepository.findHistoryByTaskId(input.taskId);
      const history = historyAll.slice(-30); // Limit to last 30 messages
      this.messagePersistence.persistUserMessage(input.taskId, parsedPrompt);

      resultStream = this.aiContract.generateStream({
        agent: agentWithSkillDescriptions,
        userSettings,
        parsedPrompt,
        history,
        model,
        context: input.context,
        taskId: input.taskId,
        abortSignal,
      });

      const accumulatedText = yield* resultStream;

      this.messagePersistence.persistAssistantMessage(input.taskId, accumulatedText);

      this.logger.info(`completed`);
      return accumulatedText;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      if (resultStream?.return) {
        await resultStream.return('');
      }
    }
  }

  private async getUserSettings() {
    const [settings, error] = await this.userSettingsService.getOrCreateDefault();
    this.validationService.validateUserSettingsLoaded(settings, error);
    return settings;
  }

  private parseContentParts(content: NonNullable<StreamInput['content']>, textOverride: string) {
    let replacedText = false;
    const parts = content.map((part) => {
      if (part.type === 'text') {
        if (!replacedText) {
          replacedText = true;
          return { type: 'text' as const, text: textOverride };
        }
        return { type: 'text' as const, text: part.text };
      }
      return {
        type: 'file' as const,
        mediaType: part.mimeType,
        url: part.type === 'image' ? (part.dataUrl ?? '') : `attachment://${part.attachmentId}`,
        dataUrl: part.type === 'image' ? part.dataUrl : undefined,
        textPreview: part.type === 'file' ? part.textPreview : undefined,
        name: part.name,
      };
    });
    return replacedText ? parts : [{ type: 'text' as const, text: textOverride }, ...parts];
  }
}
