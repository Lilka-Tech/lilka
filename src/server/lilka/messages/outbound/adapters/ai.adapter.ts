import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { type CallSettings, type ModelMessage, type TextStreamPart, type ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { BACKGROUND_PROCESS_SECTION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { traceSourceReference } from '@/server/lilka/execution-traces/domain/services/trace-source-reference';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { applyAiCallSettingsPolicy } from '@/server/shared/modules/ai/ai-call-settings-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import {
  type AssistantGenerationResult,
  type AttachedSkillMetadata,
  type MessageStreamChunk,
  type ParsedUserPrompt,
  SUBAGENT_TOOL_NAMES,
  type SubagentDiscoveryContext,
  type SubagentGenerationResult,
  type ToolSetBuildOptions,
  type WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import { AiContract } from '../../domain/contracts/ai.contract';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '../../domain/entities/message.entity';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { formatDirectSkillInstructions } from '../../domain/services/capability-context.formatter';
import { ConversationHistoryWindowService } from '../../domain/services/conversation-history-window.service';
import { formatAssistantHistoryContent } from '../../domain/services/message-history-context.service';
import { MidGenerationCompactionService } from '../../domain/services/mid-generation-compaction.service';
import { drainSubagentStream } from '../../domain/services/subagent-discovery.helper';
import { AiStreamMapper, type AiStreamState } from '../mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '../services/ai-stream-log-redactor.service';

interface GenerateStreamParams {
  agent: AgentEntity;
  userSettings: UserSettingsEntity;
  parsedPrompt: ParsedUserPrompt[];
  history: MessageEntity[];
  model: ModelEntity;
  context?: WorkspaceContext;
  memoryContext?: string;
  conversationContext?: string;
  projectId?: string;
  taskId?: string;
  taskContext?: {
    taskId: string;
    stepId: string | null;
    agencyId: string | null;
    tigRootId?: string | null;
    terminalStep?: boolean;
    canExitSubagency?: boolean;
    finalStepId?: string | null;
    failStepId?: string | null;
    resolveStepExecutions?: () => Promise<
      Array<{
        stepId: string;
        stepName: string;
        agentName?: string | null;
        status: string;
        attempt?: number;
        input: string;
        output?: string | null;
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  };
  conversationId?: string;
  agentId?: string;
  abortSignal?: AbortSignal;
  modelCallId?: string;
  tigGitContext?: ToolSetBuildOptions['tigGitContext'];
  onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
  onStreamPart?: (
    part: MessageStreamChunk,
    sourceReference: string,
    modelAttempt: { attempt: number; modelId: string; modelName: string; modelCallId: string; parentSpanId?: string | null },
  ) => Promise<void> | void;
  streamControls?: {
    toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
    activeTools?: string[];
  };
}

type ToolContextSnapshot = {
  description?: string;
  parameters?: unknown;
  inputSchema?: unknown;
};

type ParsedFilePrompt = Extract<ParsedUserPrompt, { type: 'file' }>;

class AiModelFallbackError extends Error {
  constructor(readonly originalError: unknown) {
    super(AiAdapter.rateLimitErrorMessage(originalError));
    this.name = 'AiModelFallbackError';
  }
}

@Injectable()
export class AiAdapter implements AiContract {
  constructor(
    @InjectPinoLogger(AiAdapter.name)
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilderContract: ToolSetBuilderContract,
    private readonly subagentExecutor: SubagentExecutorContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
    private readonly aiStreamMapper: AiStreamMapper,
    private readonly conversationHistoryWindow: ConversationHistoryWindowService,
    private readonly logRedactor: AiStreamLogRedactorService,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly midGenerationCompaction: MidGenerationCompactionService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async *generateStream(params: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const models = this.resolveModelSequence(params.model, params.agent.fallbackModels ?? []);
    this.logger.info(
      `taskId=${params.taskId ?? '<none>'} agent=${params.agent.name} model=${params.model.name} fallbackModels=[${models
        .slice(1)
        .map((model) => model.name)
        .join(', ')}]`,
    );
    const { agent, userSettings, parsedPrompt, history } = params;
    const resolvedCapabilities = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
    const useRtk = await this.resolveProjectRtkPreference(params.projectId);
    const [systemPrompt, preBuiltTools] = await Promise.all([
      this.buildSystemPrompt(agent, resolvedCapabilities, params.context, params.memoryContext, params.conversationContext),
      this.toolSetBuilderContract.buildToolSet(resolvedCapabilities.toolPermissions, {
        toolUseMode: agent.toolUseMode,
        skillUseMode: agent.skillUseMode,
        mcpUseMode: agent.mcpUseMode,
        toolExecutionMode: agent.toolExecutionMode ?? ToolExecutionMode.SYNC,
        workspaceCwd: params.context?.currentPath,
        skillRefs: this.getSkillRefs(resolvedCapabilities.skills),
        attachedSkills: this.getAttachedSkills(resolvedCapabilities.skills),
        subagentDiscovery: this.buildSubagentDiscovery(agent, models[0], params.userSettings, params.abortSignal),
        subagentToolNames: [...SUBAGENT_TOOL_NAMES],
        abortSignal: params.abortSignal,
        taskContext: params.taskContext,
        conversationId: params.conversationId,
        agentId: params.agentId,
        projectId: params.projectId,
        useRtk,
        tigGitContext: params.tigGitContext,
      }) as Promise<ToolSet>,
    ]);
    let lastError: unknown;
    let streamPartIndex = 0;

    for (const [index, model] of models.entries()) {
      const state = this.aiStreamMapper.createState();
      // A caller that owns the durable journal also owns the causal identity.
      // UUID fallback keeps standalone adapter consumers backwards compatible.
      const modelCallId = index === 0 && params.modelCallId ? params.modelCallId : randomUUID();
      try {
        const settings = this.toCallSettings(model, agent, userSettings, params.abortSignal, { disableTimeout: Boolean(params.taskId) });
        const tools = preBuiltTools;
        const providerOptions = this.buildProviderOptions(model, agent, systemPrompt);
        const toolOverhead = Object.keys(tools).length * 500;
        const historyWindow = this.conversationHistoryWindow.bound({
          history,
          currentPrompt: parsedPrompt,
          model,
          contextOverhead: [systemPrompt, '~'.repeat(toolOverhead), this.stringifyForHistoryBudget(providerOptions)],
        });
        this.logger.info(
          `historyWindow=${JSON.stringify({
            model: model.name,
            inputMessages: history.length,
            sentMessages: historyWindow.length,
          })}`,
        );
        const message = this.toModelMessages(parsedPrompt, historyWindow);

        const result = await this.buildStreamResult(settings, message, model, tools, systemPrompt, providerOptions, {
          contextWindow: model.contextWindow,
          userPrompt: parsedPrompt
            .map((p) => (p.type === 'text' ? p.text : ''))
            .join('\n')
            .trim(),
          useCompaction: Boolean(params.taskId),
          taskId: params.taskId,
          stepId: params.taskContext?.stepId,
          toolChoice: params.streamControls?.toolChoice,
          activeTools: params.streamControls?.activeTools,
        });
        this.logger.info(`[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}]`);

        if (params.onContextReady) {
          try {
            await params.onContextReady({
              systemPrompt,
              messages: message,
              tools: Object.keys(tools).map((name) => {
                const t = tools[name] as ToolContextSnapshot;
                return { name, description: t.description || '', parameters: t.parameters || t.inputSchema || {} };
              }),
              model: {
                id: model.id,
                name: model.name,
                contextWindow: model.contextWindow ?? null,
                supportsTools: model.supportsTools,
                supportsStreaming: model.supportsStreaming,
              },
              callSettings: this.snapshotCallSettings(settings),
              providerEnvelope: {
                providerName: model.provider?.name ?? null,
                baseUrl: model.provider?.baseUrl ?? null,
                sendSystemPrompt: !this.usesOAuthAccountProvider(model),
                providerOptions,
                toolChoice: params.streamControls?.toolChoice ?? 'auto',
                activeTools: params.streamControls?.activeTools ?? Object.keys(tools),
              },
              effectivePermissions: {
                toolUseMode: agent.toolUseMode,
                skillUseMode: agent.skillUseMode,
                mcpUseMode: agent.mcpUseMode,
                toolPermissionCount: resolvedCapabilities.toolPermissions.length,
              },
              attempt: index + 1,
              modelCallId,
              modelConfig: providerOptions,
              timestamp: new Date().toISOString(),
            });
          } catch (err) {
            this.logger.error(`Failed to invoke onContextReady: ${err}`);
          }
        }

        const modelAttempt = { attempt: index + 1, modelId: model.id, modelName: model.name, modelCallId };
        yield* this.processStream(agent, model, params.userSettings, result, state, params.abortSignal, async (part) => {
          await params.onStreamPart?.(part, `${modelCallId}:${traceSourceReference(part, streamPartIndex++)}`, modelAttempt);
        });
        yield* this.tryFallbackText(result, state);
        this.assertMeaningfulGeneration(params, agent, state);

        this.logger.debug(`completed model="${model.name}" fallbackAttempt=${index > 0}`);
        return this.aiStreamMapper.toGenerationResult(state);
      } catch (error) {
        lastError = error instanceof AiModelFallbackError ? error.originalError : error;
        if (this.canTryNextModel(error, state, index, models.length)) {
          this.logger.warn(
            `[stream:model-fallback] agent="${agent.name}" failedModel="${model.name}" nextModel="${models[index + 1].name}" reason="${AiAdapter.rateLimitErrorMessage(
              lastError,
            )}"`,
          );
          const fallback = { type: 'provider-fallback' as const, from: model.name, to: models[index + 1].name, providerType: 'model' as const };
          await params.onStreamPart?.(fallback, `${modelCallId}:${traceSourceReference(fallback, streamPartIndex++)}`, {
            attempt: index + 1,
            modelId: model.id,
            modelName: model.name,
            modelCallId,
          });
          yield fallback;
          continue;
        }
        throw lastError;
      }
    }

    throw lastError instanceof Error ? lastError : new Error(AiAdapter.rateLimitErrorMessage(lastError));
  }

  async generateConversationTitle(params: {
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    model: ModelEntity;
    userPrompt: string;
    abortSignal?: AbortSignal;
  }): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ agentId: params.agent.id, promptLength: params.userPrompt.length })}`);
    const systemPrompt = 'Crie um titulo curto e direto para esta conversa. Responda apenas o titulo, sem aspas, sem pontuação extra.';
    const result = this.aiStreamMapper.buildStreamResult({
      settings: {
        temperature: 0.2,
        maxOutputTokens: 256,
        abortSignal: this.buildAbortSignal(params.userSettings.defaultTimeout, params.abortSignal),
      },
      model: await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(params.model)),
      systemPrompt,
      sendSystemPrompt: !this.usesOAuthAccountProvider(params.model),
      providerOptions: this.buildProviderOptions(params.model, params.agent, systemPrompt),
      messages: [{ role: 'user', content: params.userPrompt }],
      tools: {},
    });
    const title = this.sanitizeTitle(await result.text);
    this.logger.debug(`completed=${JSON.stringify({ titleLength: title.length })}`);
    return title;
  }

  private async *processStream(
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    result: ReturnType<AiStreamMapper['buildStreamResult']>,
    state: AiStreamState,
    abortSignal?: AbortSignal,
    onStreamPart?: (part: MessageStreamChunk) => Promise<void>,
  ): AsyncGenerator<MessageStreamChunk> {
    for await (const chunk of result.fullStream) {
      this.logChunk(chunk);
      if (chunk.type === 'error' && !this.hasMeaningfulStreamOutput(state) && !this.isAbortError(chunk.error)) {
        await onStreamPart?.(this.aiStreamMapper.normalizeChunk(chunk));
        throw new AiModelFallbackError(chunk.error);
      }
      this.aiStreamMapper.captureChunk(chunk, state);

      if (chunk.type === 'tool-call' && (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) {
        const subagentResult = yield* this.handleSubagentToolCall(chunk.toolName, chunk.input, agent, model, userSettings, abortSignal);
        this.aiStreamMapper.captureSubagentResult(state, subagentResult);
        continue;
      }

      const normalized = this.aiStreamMapper.normalizeChunk(chunk);
      await onStreamPart?.(normalized);
      yield normalized;
    }
  }

  private async *handleSubagentToolCall(
    toolName: string,
    input: unknown,
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<MessageStreamChunk, SubagentGenerationResult, unknown> {
    const args = input as {
      prompt?: string;
      systemPrompt?: string;
      objective?: string;
      suggestedTasks?: string[];
      leaderSystemPrompt?: string;
    };

    const stream =
      toolName === 'spawn_subagent'
        ? this.subagentExecutor.executeSubagentStream({
            parentAgent: agent,
            model,
            prompt: args.prompt ?? '',
            systemPrompt: args.systemPrompt ?? '',
            depth: 1,
            userSettings,
            abortSignal,
          })
        : this.subagentExecutor.executeTeamStream({
            parentAgent: agent,
            model,
            objective: args.objective ?? '',
            suggestedTasks: args.suggestedTasks ?? [],
            leaderSystemPrompt: args.leaderSystemPrompt ?? '',
            depth: 1,
            userSettings,
            abortSignal,
          });

    return yield* stream;
  }

  private async buildStreamResult(
    settings: CallSettings,
    message: ModelMessage[],
    model: ModelEntity,
    tools: ToolSet,
    systemPrompt: string,
    providerOptions: Record<string, unknown>,
    options?: {
      contextWindow?: number | null;
      userPrompt?: string;
      useCompaction?: boolean;
      toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
      activeTools?: string[];
      taskId?: string;
      stepId?: string | null;
    },
  ) {
    const modelInstance = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    const buildInput = {
      settings,
      model: modelInstance,
      providerOptions,
      systemPrompt,
      sendSystemPrompt: !this.usesOAuthAccountProvider(model),
      messages: message,
      tools,
      contextWindow: options?.contextWindow,
      toolChoice: options?.toolChoice,
      activeTools: options?.activeTools,
    };

    if (options?.useCompaction && options.contextWindow && options.contextWindow > 0 && options.userPrompt) {
      return {
        fullStream: this.aiStreamMapper.streamWithCompaction({
          buildInput,
          compactionService: this.midGenerationCompaction,
          userPrompt: options.userPrompt,
          taskId: options.taskId,
          stepId: options.stepId,
          modelMetadata: {
            modelId: model.id,
            modelName: model.name,
            provider: model.provider?.name ?? null,
            contextWindow: model.contextWindow ?? null,
          },
        }),
        text: Promise.resolve(''),
      };
    }

    return this.aiStreamMapper.buildStreamResult(buildInput);
  }

  private async buildSystemPrompt(
    agent: AgentEntity,
    resolvedCapabilities: ResolvedAgentCapabilities,
    context?: WorkspaceContext,
    memoryContext?: string,
    conversationContext?: string,
  ): Promise<string> {
    const toolInstructions = agent.toolUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryToolInstructions() : '';
    const discoverySkillInstructions =
      agent.skillUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.querySkillInstructions() : '';
    const skillInstructions =
      agent.skillUseMode === AgentCapabilityMode.DIRECT ? formatDirectSkillInstructions(resolvedCapabilities.skills) : discoverySkillInstructions;

    const mcpInstructions = agent.mcpUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryMcpInstructions() : '';

    return [
      agent.systemPrompt || '',
      agent.toolExecutionMode === ToolExecutionMode.ASYNC ? BACKGROUND_PROCESS_SECTION : '',
      toolInstructions,
      skillInstructions,
      mcpInstructions,
      this.formatMemoryContext(memoryContext),
      this.formatConversationContext(conversationContext),
      this.formatWorkspaceContext(context),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private buildProviderOptions(model: ModelEntity, agent?: AgentEntity, systemPrompt?: string): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    const providerName = model.provider?.name?.toLowerCase();
    const existing = (options.providerOptions ?? {}) as Record<string, unknown>;

    if (providerName === 'openrouter' && this.isReasoningModel(model.name)) {
      // biome-ignore lint/style/useNamingConvention: OpenRouter provider option uses its documented wire key
      existing.openrouter = { reasoning: { max_tokens: 256 } };
    }

    if (systemPrompt && this.usesOAuthAccountProvider(model)) {
      existing.openai = { ...((existing.openai as Record<string, unknown>) ?? {}), instructions: systemPrompt, store: false };
    }

    if (agent?.reasoningEffort != null && providerName !== ProviderName.APPLE_INTELLIGENCE) {
      existing.openai = { ...((existing.openai as Record<string, unknown>) ?? {}), reasoningEffort: agent.reasoningEffort };
      existing.anthropic = { ...((existing.anthropic as Record<string, unknown>) ?? {}), reasoningEffort: agent.reasoningEffort };
    }

    if (Object.keys(existing).length > 0) options.providerOptions = existing;

    return options;
  }

  private usesOAuthAccountProvider(model: ModelEntity): boolean {
    return model.provider?.name?.toLowerCase().endsWith('-account') ?? false;
  }

  private getSkillRefs(skills: SkillWithFiles[]): string[] {
    return skills.flatMap((skill) => [skill.id, skill.name]).filter(Boolean);
  }

  private getAttachedSkills(skills: SkillWithFiles[]): AttachedSkillMetadata[] {
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      files: ((skill.files ?? []) as Array<{ path: string }>).map((file) => ({ path: file.path })),
    }));
  }

  private buildSubagentDiscovery(
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
  ): SubagentDiscoveryContext {
    return {
      depth: 1,
      executeSubagent: async (toolName, args) => {
        const stream =
          toolName === 'spawn_subagent'
            ? this.subagentExecutor.executeSubagentStream({
                parentAgent: agent,
                model,
                prompt: String(args.prompt ?? ''),
                systemPrompt: String(args.systemPrompt ?? ''),
                depth: 1,
                userSettings,
                abortSignal,
              })
            : this.subagentExecutor.executeTeamStream({
                parentAgent: agent,
                model,
                objective: String(args.objective ?? ''),
                suggestedTasks: Array.isArray(args.suggestedTasks) ? args.suggestedTasks.map(String) : [],
                leaderSystemPrompt: String(args.leaderSystemPrompt ?? ''),
                depth: 1,
                userSettings,
                abortSignal,
              });
        return drainSubagentStream(stream);
      },
    };
  }

  private stringifyForHistoryBudget(value: unknown): string {
    try {
      return (
        JSON.stringify(value, (_key, item) => {
          if (typeof item === 'function') return '[function]';
          return item;
        }) ?? ''
      );
    } catch {
      return '';
    }
  }

  private snapshotCallSettings(settings: CallSettings): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(settings)
        .filter(([key, value]) => key !== 'abortSignal' && typeof value !== 'function')
        .map(([key, value]) => [key, value]),
    );
  }

  private toCallSettings(
    model: ModelEntity,
    agent: AgentEntity | undefined,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
    options: { disableTimeout?: boolean } = {},
  ): CallSettings {
    return applyAiCallSettingsPolicy(model, {
      temperature: this.optionalNumber(agent?.temperature ?? userSettings.defaultTemperature),
      topP: this.optionalNumber(agent?.topP ?? userSettings.defaultTopP),
      presencePenalty: this.optionalNumber(agent?.presencePenalty ?? userSettings.defaultPresencePenalty),
      frequencyPenalty: this.optionalNumber(agent?.frequencyPenalty ?? userSettings.defaultFrequencyPenalty),
      abortSignal: this.buildAbortSignal(options.disableTimeout ? undefined : userSettings.defaultTimeout, abortSignal),
    });
  }

  private optionalNumber(value: number | null | undefined): number | undefined {
    return value == null ? undefined : value;
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
  }

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }

  private toModelMessages(currentPrompt: ParsedUserPrompt[], history: MessageEntity[]): ModelMessage[] {
    const historyMessages = history.flatMap((msg) => {
      if (msg.input && msg.output) {
        return [
          { role: 'user', content: msg.input },
          { role: 'assistant', content: formatAssistantHistoryContent(msg) },
        ] as ModelMessage[];
      }

      if (msg.output) {
        return [{ role: 'assistant', content: formatAssistantHistoryContent(msg) }] as ModelMessage[];
      }

      const content = Array.isArray(msg.content)
        ? msg.content.map((part) => {
            if (part.type === 'file') {
              return { type: 'text', text: this.formatFileAsText(part as ParsedFilePrompt, true) };
            }
            if (part.type === 'text' && typeof part.text === 'string') return { type: 'text', text: part.text };
            if (part.type === 'review-comment')
              return { type: 'text', text: this.formatReviewComment(part as Extract<ParsedUserPrompt, { type: 'review-comment' }>) };
            if (part.type === 'workspace-integration')
              return { type: 'text', text: this.formatWorkspaceIntegration(part as { commitSha: string; changedFiles: string[] }) };
            return part;
          })
        : msg.content;

      return [
        {
          role: msg.role === 'tool' ? 'assistant' : msg.role,
          content: content as string | ModelMessage['content'],
          ...(msg.providerOptions ? { providerOptions: msg.providerOptions } : {}),
        } as ModelMessage,
      ];
    });

    const currentMessage = {
      role: 'user',
      content: currentPrompt.map((part) => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        if (part.type === 'review-comment') return { type: 'text', text: this.formatReviewComment(part) };
        if (part.delivery === 'native' && part.dataUrl) {
          if (part.mediaType.startsWith('image/')) return { type: 'image', image: part.dataUrl, mediaType: part.mediaType };
          return { type: 'file', data: part.dataUrl, mediaType: part.mediaType, filename: part.name };
        }
        return { type: 'text', text: this.formatFileAsText(part) };
      }),
    } as ModelMessage;

    return [...historyMessages, currentMessage];
  }

  private truncateHistoryText(text: string, limit = 2000): string {
    if (text.length <= limit) return text;
    return `${text.slice(0, limit)}\n\n[Texto truncado no histórico]`;
  }

  private formatFileAsText(part: ParsedFilePrompt, truncatePreview = false): string {
    const label = part.name ? `Arquivo: ${part.name}` : 'Arquivo anexado';
    const path = part.path ? `\nPath: ${part.path}` : '';
    const size = typeof part.size === 'number' ? `\nTamanho: ${part.size} bytes` : '';
    const preview = part.textPreview
      ? `\n\n${truncatePreview ? this.truncateHistoryText(part.textPreview) : part.textPreview}`
      : part.url
        ? `\n${part.url}`
        : '';
    return `${label}${path}\nMIME: ${part.mediaType}${size}${preview}`;
  }

  private formatReviewComment(part: Extract<ParsedUserPrompt, { type: 'review-comment' }>): string {
    return [
      'Comentário de revisão anexado:',
      ...(part.repositoryId ? [`Repositório: ${part.repositoryRelativePath || part.repositoryId} (${part.repositoryId})`] : []),
      `Arquivo: ${part.filePath}`,
      `Linha: ${part.line} (${part.side})`,
      `Revisão: ${part.revisionId}`,
      `Comentário: ${part.comment}`,
      `Trecho:\n${part.hunk}`,
    ].join('\n');
  }

  private formatWorkspaceIntegration(part: { commitSha: string; changedFiles: string[] }): string {
    return `Trabalho integrado no commit ${part.commitSha}. Arquivos: ${part.changedFiles.join(', ') || 'nenhum'}.`;
  }

  private isReasoningModel(modelName: string): boolean {
    return /(thinking|reasoning|deepseek-r1|qwen3|gpt-5|sonar-reasoning|kimi-k2)/i.test(modelName);
  }

  private async *tryFallbackText(result: ReturnType<AiStreamMapper['buildStreamResult']>, state: AiStreamState): AsyncGenerator<MessageStreamChunk> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (!finalText) return;
      const chunk = this.aiStreamMapper.captureFallbackText(finalText, state);
      yield this.aiStreamMapper.normalizeChunk(chunk);
      this.logger.info(`[stream:fallback] used result.text, length=${finalText.length}`);
    } catch (err) {
      if (!this.hasMeaningfulStreamOutput(state) && !this.isAbortError(err)) {
        throw new AiModelFallbackError(err);
      }
      this.logger.warn('AI fallback text retrieval failed', err);
    }
  }

  private async resolveProjectRtkPreference(projectId?: string): Promise<boolean> {
    if (!projectId || !this.moduleRef) return false;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      return (await projects.findById(projectId))?.useRtk ?? false;
    } catch {
      return false;
    }
  }

  private resolveModelSequence(primaryModel: ModelEntity, fallbackModels: ModelEntity[]): ModelEntity[] {
    const seen = new Set<string>();
    return [primaryModel, ...fallbackModels].filter((model) => {
      if (seen.has(model.id)) return false;
      seen.add(model.id);
      return true;
    });
  }

  private canTryNextModel(error: unknown, state: AiStreamState, index: number, modelCount: number): boolean {
    if (index >= modelCount - 1) return false;
    if (this.hasMeaningfulStreamOutput(state)) return false;
    const rootError = error instanceof AiModelFallbackError ? error.originalError : error;
    if (this.isAbortError(rootError)) return false;
    if (error instanceof AiModelFallbackError) return true;
    if (this.isRateLimitError(error)) return true;
    return true;
  }

  private isAbortError(error: unknown): boolean {
    if (!error) return false;
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (typeof error === 'object') {
      const record = error as Record<string, unknown>;
      if (record.name === 'AbortError') return true;
      if (this.isAbortError(record.cause)) return true;
    }
    const message = AiAdapter.rateLimitErrorMessage(error).toLowerCase();
    return message.includes('aborted') || message.includes('abort signal') || message.includes('task execution timed out') || message.includes('timed out');
  }

  private hasMeaningfulStreamOutput(state: AiStreamState): boolean {
    if (state.accumulatedText.trim().length > 0) return true;
    return state.streamParts.some((part) => ['text-delta', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error'].includes(part.type));
  }

  private isRateLimitError(error: unknown): boolean {
    if (!error) return false;
    if (typeof error === 'object') {
      const record = error as Record<string, unknown>;
      if (record.status === 429 || record.statusCode === 429 || record.code === 429) return true;
      if (record.code === 'rate_limit_exceeded' || record.code === 'RESOURCE_EXHAUSTED') return true;
      if (this.isRateLimitError(record.cause) || this.isRateLimitError(record.error) || this.isRateLimitError(record.response)) return true;
    }
    const message = AiAdapter.rateLimitErrorMessage(error).toLowerCase();
    return message.includes('429') || message.includes('rate limit') || message.includes('too many requests') || message.includes('quota exceeded');
  }

  static rateLimitErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  private assertMeaningfulGeneration(params: GenerateStreamParams, agent: AgentEntity, state: AiStreamState): void {
    if (params.abortSignal?.aborted) {
      const reason = params.abortSignal.reason;
      if (reason instanceof Error) throw reason;
      throw new Error(typeof reason === 'string' ? reason : 'Task execution timed out');
    }

    if (state.accumulatedText.trim().length === 0) {
      const streamError = this.extractStreamErrorMessage(state);
      if (streamError) {
        throw new Error(`Agent "${agent.name}" failed: ${streamError}`);
      }

      const toolError = this.extractFailedToolMessage(state);
      if (toolError) {
        throw new Error(toolError);
      }

      if (params.taskId) {
        throw new Error(`Agent "${agent.name}" returned an empty response during task execution.`);
      }
      throw new Error(`O agente "${agent.name}" foi interrompido ou não retornou uma resposta.`);
    }
  }

  private extractFailedToolMessage(state: AiStreamState): string | null {
    for (const part of state.streamParts) {
      if (part.type === 'tool-error') {
        const error = (part as { error?: unknown }).error;
        return `A ferramenta "${String((part as { toolName?: unknown }).toolName ?? '')}" falhou: ${AiAdapter.rateLimitErrorMessage(error)}`;
      }
      if (part.type === 'tool-result') {
        const output = (part as { output?: unknown }).output;
        if (output && typeof output === 'object') {
          const out = output as { success?: boolean; error?: string };
          if (out.success === false && out.error) {
            return `A ferramenta "${String((part as { toolName?: unknown }).toolName ?? '')}" falhou: ${out.error}`;
          }
        }
      }
    }
    return null;
  }

  private extractStreamErrorMessage(state: AiStreamState): string | null {
    for (const part of state.streamParts) {
      if (part.type !== 'error') continue;
      const error = (part as { error?: unknown }).error;
      return AiAdapter.rateLimitErrorMessage(error);
    }
    return null;
  }

  private formatWorkspaceContext(context?: WorkspaceContext): string {
    if (!context?.currentPath && !context?.worktree) return '';

    const lines = ['\n\nContexto do workspace:'];
    if (context.currentPath) {
      lines.push(`- Diretório atual do usuário: ${context.currentPath}`);
    }
    if (context.worktree) {
      lines.push(
        '- Git worktree ativo:',
        `  - Repositório: ${context.worktree.repoPath}`,
        `  - Worktree: ${context.worktree.worktreePath}`,
        `  - Branch: ${context.worktree.branch}`,
        `  - Branch base: ${context.worktree.baseBranch}`,
        `  - Task ID: ${context.worktree.taskId}`,
      );
    }
    return lines.join('\n');
  }

  private formatMemoryContext(memoryContext?: string): string {
    const trimmed = memoryContext?.trim();
    if (!trimmed) return '';
    return [
      '## MemPalace (memória persistente)',
      'O bloco abaixo veio do MemPalace e complementa seu system prompt.',
      'Trate cada "Memória principal" como diretriz obrigatória.',
      'As memórias granulares são uma amostra; use query_memories ou search_memories quando precisar de contexto adicional.',
      trimmed,
    ].join('\n\n');
  }

  private formatConversationContext(conversationContext?: string): string {
    const trimmed = conversationContext?.trim();
    if (!trimmed) return '';
    return trimmed;
  }

  private sanitizeTitle(title: string): string {
    const normalized = title
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return normalized.length > 80 ? normalized.slice(0, 80).trim() : normalized;
  }

  private logChunk(chunk: TextStreamPart<ToolSet>): void {
    const message = this.logRedactor.formatChunk(chunk);
    if (!message) return;
    if (chunk.type === 'error') {
      this.logger.error(message);
      return;
    }
    this.logger.info(message);
  }
}
