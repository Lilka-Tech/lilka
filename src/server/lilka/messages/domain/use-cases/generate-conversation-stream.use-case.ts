import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { LocalAttachmentRef, MessageStreamChunk, ParsedUserPrompt, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { ImprovementSignalContract } from '../contracts/improvement-signal.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';
import { ConversationTitleService } from '../services/conversation-title.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';

@Injectable()
export class GenerateConversationStreamUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly conversationService: ConversationContract,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly localAttachmentResolver: LocalAttachmentResolverService,
    private readonly streamCollector: AssistantStreamCollectorService,
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly conversationTitleService: ConversationTitleService,
    private readonly memoryContext: MemoryContextContract,
    private readonly improvementSignals: ImprovementSignalContract,
    @InjectPinoLogger(GenerateConversationStreamUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async *execute(input: {
    conversationId?: UUID;
    userPrompt: string;
    agentId: UUID;
    title?: string;
    kind?: ConversationKind;
    surface?: ConversationSurface;
    projectId?: UUID;
    attachments?: LocalAttachmentRef[];
    uploadedAttachmentParts?: ParsedUserPrompt[];
    context?: WorkspaceContext;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<MessageStreamChunk, string, unknown> {
    this.logger.info(
      `Generating conversation message stream: ${JSON.stringify({
        conversationId: input.conversationId,
        agentId: input.agentId,
        promptLength: input.userPrompt.length,
        attachments: input.attachments?.length ?? 0,
        hasContext: Boolean(input.context),
      })}`,
    );

    let resultStream: ReturnType<AiContract['generateStream']> | undefined;
    let resolvedConversationId: UUID | null = null;
    let partialText = '';
    let assistantPersisted = false;
    let titlePromise: Promise<string | null> | null = null;

    const agent = await this.agentService.queryAgentById(input.agentId);
    this.logger.info(
      `Loaded agent for conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, model: agent.model?.name })}`,
    );

    const conversationId = await this.resolveConversationId(input);
    resolvedConversationId = conversationId;
    if (!input.conversationId) {
      yield { type: 'conversation-created', conversationId };
      titlePromise = this.conversationTitleService.generateAndUpdate({
        conversationId,
        agentId: input.agentId,
        userPrompt: input.userPrompt,
        abortSignal: input.abortSignal,
      });
    }

    const resolvedPrompt = await this.promptDirectiveResolver.resolve(input.userPrompt);
    const attachmentParts = await this.localAttachmentResolver.resolve(input.attachments ?? [], agent.model);
    const userSettings = await this.userSettingsService.getOrCreateDefault();

    const parsedPrompt: ParsedUserPrompt[] = [
      ...this.userPromptParser.parse(resolvedPrompt.prompt),
      ...resolvedPrompt.parts,
      ...attachmentParts,
      ...(input.uploadedAttachmentParts ?? []),
    ];

    this.logger.info(
      `Prepared conversation prompt: ${JSON.stringify({
        conversationId,
        parts: parsedPrompt.length,
        directiveParts: resolvedPrompt.parts.length,
        attachmentParts: attachmentParts.length + (input.uploadedAttachmentParts?.length ?? 0),
      })}`,
    );

    const loadedHistory = await this.messagesRepository.findHistoryByConversationId(conversationId);
    const history = this.historyWindow.bound({
      history: loadedHistory,
      currentPrompt: parsedPrompt,
      model: agent.model,
      maxOutputTokens: agent.maxTokens ?? userSettings.defaultMaxTokens,
    });
    await this.messagesRepository.createUserConversationMessage(conversationId, parsedPrompt);
    this.logger.info(`Loaded conversation history: ${JSON.stringify({ conversationId, messages: loadedHistory.length, boundedMessages: history.length })}`);
    const memoryContext = await this.memoryContext.buildContext({
      agentId: input.agentId,
      projectId: input.projectId ?? null,
      conversationId,
      query: input.userPrompt,
    });

    try {
      resultStream = this.aiContract.generateStream({
        agent,
        userSettings,
        parsedPrompt,
        history,
        model: agent.model,
        context: input.context,
        memoryContext,
        abortSignal: input.abortSignal,
      });

      const generation = yield* this.streamCollector.forward(resultStream, undefined, (text) => {
        partialText += text;
      });

      await this.messagesRepository.createAssistantConversationMessage(conversationId, generation);
      assistantPersisted = true;
      await this.captureImprovementSignal({
        type: ImprovementSignalType.EXECUTION_RESULT,
        scopeType: MemoryScopeType.CONVERSATION,
        scopeId: conversationId,
        content: generation.text || 'Conversation generation completed.',
        source: 'message.generateConversationStream',
        conversationId,
        metadata: {
          agentId: input.agentId,
          projectId: input.projectId ?? null,
          usage: generation.usage ?? null,
          finishReason: generation.finishReason ?? null,
        },
      });

      await this.conversationService.touch(conversationId);

      const generatedTitle = await titlePromise;

      if (generatedTitle) {
        yield { type: 'conversation-title-updated', conversationId, title: generatedTitle };
      }

      this.logger.info(
        `Generated conversation message stream: ${JSON.stringify({
          conversationId,
          textLength: generation.text.length,
          streamParts: generation.streamParts.length,
        })}`,
      );

      return generation.text;
    } catch (error) {
      if (!assistantPersisted && resolvedConversationId && partialText.trim().length > 0) {
        await this.messagesRepository.createAssistantConversationMessage(resolvedConversationId, { text: partialText, streamParts: [] });
        await this.conversationService.touch(resolvedConversationId);
      }

      this.logger.error(
        `Failed to generate conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`,
      );

      throw error;
    } finally {
      if (resultStream?.return) {
        await resultStream.return(undefined as never);
      }
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async captureImprovementSignal(input: Parameters<ImprovementSignalContract['create']>[0]): Promise<void> {
    try {
      await this.improvementSignals.create(input);
    } catch (error) {
      this.logger.warn(`Failed to capture improvement signal: ${this.errorMessage(error)}`);
    }
  }

  private async resolveConversationId(input: {
    conversationId?: UUID;
    userPrompt: string;
    title?: string;
    kind?: ConversationKind;
    surface?: ConversationSurface;
    projectId?: UUID;
  }): Promise<UUID> {
    if (input.conversationId) {
      await this.conversationService.queryById(input.conversationId);
      return input.conversationId;
    }

    const conversation = await this.conversationService.create({
      title: input.title?.trim() || this.defaultTitle(input.userPrompt),
      kind: input.kind ?? ConversationKind.AGENT,
      surface: input.surface ?? ConversationSurface.CHAT,
      projectId: input.projectId,
    });

    return conversation.id;
  }

  private defaultTitle(prompt: string): string {
    const normalized = prompt.trim().replace(/\s+/g, ' ');
    return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized || 'Nova conversa';
  }
}
