import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { IdleTimerRegistryContract } from '@/server/lilka/triggers/domain/contracts/idle-timer-registry.contract';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type {
  LocalAttachmentRef,
  MessageStreamChunk,
  ParsedUserPrompt,
  StoredStreamPart,
  WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpPermittedMcp } from '../../outbound/adapters/acp-stream.adapter';
import { AcpStreamAdapter } from '../../outbound/adapters/acp-stream.adapter';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpWarmSessionService } from '../services/acp-warm-session.service';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';
import { ConversationTitleService } from '../services/conversation-title.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';
import { PrepareConversationContextUseCase } from './prepare-conversation-context.use-case';

@Injectable()
export class GenerateConversationStreamUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly acpStream: AcpStreamAdapter,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly conversationService: ConversationContract,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly localAttachmentResolver: LocalAttachmentResolverService,
    private readonly streamCollector: AssistantStreamCollectorService,
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly prepareConversationContext: PrepareConversationContextUseCase,
    private readonly conversationTitleService: ConversationTitleService,
    private readonly memoryContext: MemoryContextContract,
    private readonly moduleRef: ModuleRef,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly acpWarmSession: AcpWarmSessionService,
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
    warmSessionId?: UUID;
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
    const partialStreamParts: StoredStreamPart[] = [];
    let assistantPersisted = false;
    let titlePromise: Promise<string | null> | null = null;
    /** Tracks the model entity that was actually used for cost calculation (ISSUE 1). */
    let usedModelEntity: ModelEntity | null | undefined;

    const agent = await this.agentService.queryAgentById(input.agentId);
    this.logger.info(
      `Loaded agent for conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, model: agent.model?.name })}`,
    );

    const conversationId = await this.resolveConversationId({ ...input, targetName: agent.name });
    resolvedConversationId = conversationId;
    if (!input.conversationId) {
      yield { type: 'conversation-created', conversationId };
    }
    const conversation = await this.conversationService.touch(conversationId);

    // Reset idle timers on every chat message (not agency/task executions)
    if (conversation.kind !== ConversationKind.AGENCY) {
      this.resetIdleTimers();
    }

    const [resolvedPrompt, attachmentParts, userSettings] = await Promise.all([
      this.promptDirectiveResolver.resolve(input.userPrompt, (conversation.projectId ?? input.projectId) as UUID | null | undefined),
      agent.model ? this.localAttachmentResolver.resolve(input.attachments ?? [], agent.model) : Promise.resolve([]),
      this.userSettingsService.getOrCreateDefault(),
    ]);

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

    const systemPrompt = agent.systemPrompt ?? undefined;

    const [loadedConversationHistory, activeContextHistory] = await Promise.all([
      this.messagesRepository.findHistoryByConversationId(conversationId),
      this.messagesRepository.findContextHistoryByConversationId(conversationId),
    ]);
    if (loadedConversationHistory.length === 0) {
      titlePromise = this.conversationTitleService.generateAndUpdate({
        conversationId,
        agentId: input.agentId,
        userPrompt: input.userPrompt,
        abortSignal: input.abortSignal,
      });
    }
    const executionSequence = agent.resolvedExecutionSequence ?? [];
    const isAcpAgent = executionSequence.length > 0 && executionSequence[0].type === 'acp';
    let history = activeContextHistory;
    let conversationContext: string | undefined;

    // Memory context is built for every agent, regardless of backend type.
    const memoryContext = await this.memoryContext.buildContext({
      agentId: input.agentId,
      projectId: conversation.projectId ?? input.projectId ?? null,
      agencyId: conversation.kind === ConversationKind.AGENCY ? (conversation.targetId ?? null) : null,
      conversationId,
      query: input.userPrompt,
    });

    // Context preparation: use the first model in the sequence for sliding window/compaction.
    // KNOWN LIMITATION: If the first model fails and fallback switches to a different model or ACP,
    // the pre-prepared context may be sized for the wrong context window. This is acceptable because:
    // 1. Most sequences have same-size models or ACP-only entries.
    // 2. Deferring context prep into the fallback loop would require re-preparing history per attempt,
    //    which is expensive and complicates streaming setup.
    // If no model entry exists, ACP manages its own context window — use raw history.
    const firstModelEntry = executionSequence.find((e): e is Extract<typeof e, { type: 'model' }> => e.type === 'model');
    const firstModelEntity = firstModelEntry?.entity;

    if (firstModelEntity && !isAcpAgent) {
      const preparedContext = await this.prepareConversationContext.execute({
        conversationId,
        strategy: agent.contextStrategy,
        history: activeContextHistory,
        currentPrompt: parsedPrompt,
        model: firstModelEntity,
        contextOverhead: [memoryContext],
      });
      history = preparedContext.history;
      conversationContext = preparedContext.conversationContext;
    } else if (firstModelEntity) {
      history = this.historyWindow.bound({
        history: activeContextHistory,
        currentPrompt: parsedPrompt,
        model: firstModelEntity,
      });
    }

    await this.messagesRepository.createUserConversationMessage(conversationId, parsedPrompt);
    this.logger.info(
      `Loaded conversation history: ${JSON.stringify({
        conversationId,
        messages: loadedConversationHistory.length,
        activeContextMessages: activeContextHistory.length,
        boundedMessages: history.length,
        contextStrategy: agent.contextStrategy,
        hasConversationContext: Boolean(conversationContext),
      })}`,
    );

    try {
      // --- Unified execution sequence loop ---
      // Fallback through legacy fields if executionSequence is empty (backward compat)
      if (executionSequence.length === 0) {
        // Legacy path: use old isAcpAgent detection and old resolution
        const legacyIsAcp = agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);
        if (legacyIsAcp) {
          const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
          const acpProviders = this.resolveAcpProviderSequence(agent);
          if (acpProviders.length === 0) throw new Error(`Agent ${agent.id} has no execution backend configured`);

          resultStream = this.acpStream.generateStream({
            agent,
            history,
            userPrompt: input.userPrompt,
            workspaceCwd: input.context?.currentPath,
            abortSignal: input.abortSignal,
            skills,
            permittedMcps: this.resolvePermittedMcps(agent),
            memoryContext,
            acpCommand: acpProviders[0].command,
            acpArgs: acpProviders[0].args?.length ? JSON.stringify(acpProviders[0].args) : null,
            acpEnv: acpProviders[0].envData ? JSON.stringify(acpProviders[0].envData) : null,
          });
        } else if (agent.model) {
          usedModelEntity = agent.model;
          resultStream = this.aiContract.generateStream({
            agent: { ...agent, systemPrompt },
            userSettings,
            parsedPrompt,
            history,
            model: agent.model,
            context: input.context,
            memoryContext,
            conversationContext,
            projectId: conversation.projectId ?? input.projectId,
            abortSignal: input.abortSignal,
            conversationId,
            agentId: input.agentId,
          });
        } else {
          throw new Error(`Agent ${agent.id} has no execution backend configured`);
        }
      } else {
        // New unified path: iterate the execution sequence
        const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
        let lastError: unknown;
        let warmConnection: ReturnType<AcpWarmSessionService['acquire']> | undefined;

        // Warm session only applies to the first entry if it's ACP
        if (input.warmSessionId && executionSequence[0].type === 'acp') {
          try {
            warmConnection = this.acpWarmSession.acquire(input.warmSessionId);
          } catch (error) {
            this.logger.warn(`ACP warm session unavailable, falling back to ephemeral spawn: ${this.errorMessage(error)}`);
          }
        }

        try {
          for (const [index, entry] of executionSequence.entries()) {
            // Reset partial state from any previous failed iteration (ISSUE 8)
            partialText = '';
            partialStreamParts.length = 0;

            const previousEntry = index > 0 ? executionSequence[index - 1] : undefined;
            const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
            const entryName = this.getExecutionEntryName(entry);
            const previousName = previousEntry ? this.getExecutionEntryName(previousEntry) : undefined;

            try {
              if (index > 0 && previousName) {
                yield { type: 'provider-fallback' as const, from: previousName, to: entryName, providerType: entry.type };
              }

              if (entry.type === 'acp') {
                resultStream = this.acpStream.generateStream({
                  agent,
                  history,
                  userPrompt: input.userPrompt,
                  workspaceCwd: input.context?.currentPath,
                  abortSignal: input.abortSignal,
                  skills,
                  permittedMcps: this.resolvePermittedMcps(agent),
                  memoryContext,
                  acpCommand: entry.entity.command,
                  acpArgs: entry.entity.args?.length ? JSON.stringify(entry.entity.args) : null,
                  acpEnv: entry.entity.envData ? JSON.stringify(entry.entity.envData) : null,
                  connection: index === 0 ? warmConnection : undefined,
                  keepAlive: index === 0 && Boolean(warmConnection),
                });
              } else {
                // For the unified sequence, disable internal model fallback (fallbackModels=[])
                // since the unified sequence is the single source of fallback order.
                resultStream = this.aiContract.generateStream({
                  agent: { ...agent, systemPrompt, fallbackModels: [] },
                  userSettings,
                  parsedPrompt,
                  history,
                  model: entry.entity,
                  context: input.context,
                  memoryContext,
                  conversationContext,
                  projectId: conversation.projectId ?? input.projectId,
                  abortSignal: input.abortSignal,
                  conversationId,
                  agentId: input.agentId,
                });
              }

              // Track which entry actually succeeded for cost calculation
              usedModelEntity = entry.type === 'model' ? entry.entity : null;
              // If we got a stream without throwing, break the loop
              break;
            } catch (error) {
              lastError = error;

              // Invalidate warm session on first ACP failure
              if (index === 0 && input.warmSessionId && warmConnection) {
                this.acpWarmSession.invalidate(input.warmSessionId, this.errorMessage(error));
                warmConnection = undefined;
              }

              // Check if we can retry with the next entry
              const canRetry = nextEntry !== undefined && this.isRetryableError(error, entry.type);
              if (canRetry) {
                this.logger.warn(
                  `[stream:unified-fallback] agent="${agent.name}" failedBackend="${entryName}" (${entry.type}) nextBackend="${this.getExecutionEntryName(nextEntry!)}" reason="${this.errorMessage(error)}"`,
                );
                continue;
              }

              throw error;
            }
          }

          if (!resultStream) {
            throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
          }
        } finally {
          if (input.warmSessionId && warmConnection) {
            this.acpWarmSession.releaseAcquire(input.warmSessionId);
          }
        }
      }

      const generation = yield* this.streamCollector.forward(
        resultStream,
        (chunk) => {
          if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error' || chunk.type === 'reasoning-delta') {
            partialStreamParts.push(chunk as StoredStreamPart);
          }
        },
        (text) => {
          partialText += text;
        },
      );

      // Use the model that actually ran for cost calculation, falling back to agent.model for legacy path
      const costModel = usedModelEntity ?? agent.model;
      if (generation.usage && costModel) {
        generation.usage.costUsd = LanguageModelUsageHelper.calculateCost({
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          pricePerMTokensIn: costModel.pricePerMTokensIn,
          pricePerMTokensOut: costModel.pricePerMTokensOut,
        });
        generation.usage.contextWindow = costModel.contextWindow ?? undefined;
      }

      await this.messagesRepository.createAssistantConversationMessage(conversationId, generation);
      assistantPersisted = true;

      this.fireConversationEndTrigger(conversationId);
      if (conversation.kind !== ConversationKind.AGENCY) {
        this.resetIdleTimers();
      }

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
      if (!assistantPersisted && resolvedConversationId && (partialText.trim().length > 0 || partialStreamParts.length > 0)) {
        await this.messagesRepository.createAssistantConversationMessage(resolvedConversationId, {
          text: partialText,
          streamParts: partialStreamParts,
        });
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

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private resolveAcpProviderSequence(agent: AgentEntity): Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> {
    const providers: Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> = [];

    if (agent.acpProvider) {
      providers.push(agent.acpProvider);
    } else if (agent.acpCommand) {
      // Backward compat: use inline fields if no provider entity
      providers.push({
        name: agent.name,
        command: agent.acpCommand,
        args: agent.acpArgs ? JSON.parse(agent.acpArgs) : undefined,
        envData: agent.acpEnv ? JSON.parse(agent.acpEnv) : undefined,
      });
    }

    if (agent.fallbackAcpProviders) {
      providers.push(...agent.fallbackAcpProviders);
    }

    return providers;
  }

  private isAcpRetryableError(error: unknown): boolean {
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      // Retryable: spawn failures, timeouts, process crashes
      return (
        msg.includes('spawn') ||
        msg.includes('enoent') ||
        msg.includes('timeout') ||
        msg.includes('exited') ||
        msg.includes('killed') ||
        msg.includes('process')
      );
    }
    return false;
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (backendType === 'acp') return this.isAcpRetryableError(error);
    // For model: rate limits, server errors, network failures
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      return msg.includes('rate') || msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('econnreset');
    }
    return false;
  }

  private getExecutionEntryName(entry: ResolvedExecutionEntry): string {
    if (entry.type === 'acp') {
      return entry.entity.name ?? entry.entity.command ?? 'ACP';
    }
    return entry.entity.name ?? 'Model';
  }

  private fireConversationEndTrigger(conversationId: UUID): void {
    try {
      const fireEventTrigger = this.moduleRef.get(FireEventTriggerUseCase, { strict: false });
      fireEventTrigger.execute(TriggerType.CONVERSATION_END, `Conversation ${conversationId} completed.`).catch(() => {});
    } catch (error) {
      this.logger.warn(`Conversation end trigger unavailable: ${this.errorMessage(error)}`);
    }
  }

  private resetIdleTimers(): void {
    try {
      const idleTimerRegistry = this.moduleRef.get(IdleTimerRegistryContract, { strict: false });
      idleTimerRegistry.resetAll();
    } catch {
      // Idle timer registry not available — skip silently
    }
  }

  private async resolveConversationId(input: {
    conversationId?: UUID;
    userPrompt: string;
    agentId: UUID;
    title?: string;
    kind?: ConversationKind;
    surface?: ConversationSurface;
    projectId?: UUID;
    targetName?: string | null;
  }): Promise<UUID> {
    if (input.conversationId) {
      await this.conversationService.queryById(input.conversationId);
      return input.conversationId;
    }

    const kind = input.kind ?? ConversationKind.AGENT;
    const conversation = await this.conversationService.create({
      title: input.title?.trim() || this.defaultTitle(input.userPrompt),
      kind,
      surface: input.surface ?? ConversationSurface.CHAT,
      targetId: kind === ConversationKind.AGENT ? input.agentId : undefined,
      targetName: input.targetName ?? null,
      projectId: input.projectId,
    });

    return conversation.id;
  }

  private defaultTitle(prompt: string): string {
    const normalized = prompt.trim().replace(/\s+/g, ' ');
    return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized || 'Nova conversa';
  }
}
