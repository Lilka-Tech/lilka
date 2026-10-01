import { randomUUID } from 'node:crypto';
import type { SharedV3ProviderOptions } from '@ai-sdk/provider';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { type CallSettings, type ModelMessage, type TextStreamPart, type ToolSet } from 'ai';
import Ajv from 'ajv';
import type { JSONSchema7 } from 'json-schema';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { BACKGROUND_PROCESS_SECTION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { traceSourceReference } from '@/server/lilka/execution-traces/domain/services/trace-source-reference';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { CustomToolResolution } from '@/server/lilka/tools/domain/types/tool.types';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { applyAiCallSettingsPolicy } from '@/server/shared/modules/ai/ai-call-settings-policy';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import {
  type AssistantGenerationResult,
  type AttachedSkillMetadata,
  type DomainLanguageModelUsage,
  isStreamInterceptedToolName,
  type MessageStreamChunk,
  type ParsedUserPrompt,
  SUBAGENT_TOOL_NAMES,
  type SubagentDiscoveryContext,
  type SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';
import { resolveMcpExpansionBindings } from '@/server/lilka/mcps/domain/services/mcp-expansion-binding.resolver';
import { createActionSurfaceRuntime } from '../../domain/action-surface/action-provider-registry';
import { ResolveAgentActionSurfaceExtensionsService } from '../../domain/action-surface/resolve-agent-action-surface-extensions.service';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '../../domain/entities/message.entity';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import { ConversationHistoryWindowService } from '../../domain/services/conversation-history-window.service';
import { GenerationMetrics } from '../../domain/services/generation-metrics';
import {
  guideInstructionBlocks,
  type InstructionBlock,
  knowledgeInstructionBlock,
  lilkaExecutionInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
  resolveSystemMessageMode,
  snapshotInstructionBlocks,
  taskMissionInstructionBlock,
} from '../../domain/services/instruction-context';
import { formatAssistantHistoryContent, formatAssistantHistoryReasoning } from '../../domain/services/message-history-context.service';
import { drainSubagentStream } from '../../domain/services/subagent-discovery.helper';
import { hasSuccessfulCorrelatedToolResult } from '../../domain/services/task-control-tool-result';
import { AiStreamMapper, type AiStreamState } from '../mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '../services/ai-stream-log-redactor.service';
import { ActionProgressChannel, streamActionProgress } from './action-surface-progress';
import { runSurfaceSystemTwo } from './action-surface-system-two';
import { AgentToolInvocationAdapter } from './agent-tool-invocation.adapter';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';

type GenerateStreamParams = Parameters<AiContract['generateStream']>[0];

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
    private readonly advisorExecutor: AdvisorExecutorContract,
    private readonly aiStreamMapper: AiStreamMapper,
    private readonly conversationHistoryWindow: ConversationHistoryWindowService,
    private readonly logRedactor: AiStreamLogRedactorService,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly githubCopilotStream: GitHubCopilotStreamAdapter,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
    @Optional() private readonly actionSurfaceExtensions?: ResolveAgentActionSurfaceExtensionsService,
  ) {}

  async generateActionFields(input: Parameters<NonNullable<AiContract['generateActionFields']>>[0]) {
    if (input.model.interactionKind !== 'generative') throw new Error('GENERATION_MODEL_MUST_BE_SYSTEM_TWO');
    const schema: JSONSchema7 = {
      type: 'object',
      properties: input.action.generatedFields,
      required: Object.keys(input.action.generatedFields),
      additionalProperties: false,
    };
    const systemPrompt = [
      input.agent.systemPrompt ?? '',
      'Produce only the declared content fields for the already selected action. You do not choose actions or call tools. Fixed targets and arguments are immutable. Return only the JSON object required by the schema.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const settings = this.toCallSettings(input.model, input.agent, input.userSettings, input.signal);
    const options = this.buildProviderOptions(input.model, input.agent) as SharedV3ProviderOptions;
    const prompt = this.aiStreamMapper.prepareProviderPrompt({
      systemPrompt,
      instructionBlocks: [],
      providerOptions: options,
      systemMessageMode: resolveSystemMessageMode(input.model.provider?.name),
      messages: [{ role: 'user', content: JSON.stringify({ request: input.userMessages, selectedAction: input.action, observations: input.observations }) }],
    });
    const contextWindow = resolveEffectiveContextWindow(input.model.contextWindow, input.userSettings.contextWindowCapTokens ?? null) ?? undefined;
    const copilot = input.model.provider?.name === 'github-copilot-account';
    const model = copilot ? undefined : await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(input.model));
    this.aiStreamMapper.assertWithinPreflightBudget({
      settings,
      model: model ?? input.model.name,
      tools: {},
      systemPrompt: prompt.system ?? systemPrompt,
      instructionBlocks: [],
      messages: prompt.messages,
      providerOptions: options,
      contextWindow,
    });
    await input.onProviderRequest?.();
    if (copilot) {
      let content = '';
      let usage: DomainLanguageModelUsage | undefined;
      for await (const chunk of this.githubCopilotStream.stream({
        model: input.model.name,
        systemPrompt: `${systemPrompt}\nSchema: ${JSON.stringify(schema)}`,
        instructionBlocks: [],
        messages: prompt.messages,
        tools: {},
        abortSignal: input.signal,
      })) {
        if (chunk.type === 'text-delta') content += chunk.text;
        if (chunk.type === 'finish') usage = this.aiStreamMapper.toDomainUsage(chunk.totalUsage);
        if (chunk.type === 'error') throw chunk.error;
      }
      const fields: unknown = JSON.parse(content);
      if (!new Ajv({ strict: false, validateFormats: false }).validate(schema, fields)) throw new Error('GENERATED_FIELDS_INVALID');
      return { fields: fields as Record<string, unknown>, usage };
    }
    if (!model) throw new Error('GENERATION_MODEL_UNAVAILABLE');
    const sdk = await loadAiRuntime();
    const result = await sdk.generateText({
      ...settings,
      model,
      messages: prompt.messages,
      ...(prompt.system ? { system: prompt.system } : {}),
      providerOptions: prompt.providerOptions?.providerOptions as SharedV3ProviderOptions | undefined,
      output: sdk.Output.object({ schema: sdk.jsonSchema<Record<string, unknown>>(schema) }),
    });
    return { fields: result.output, usage: this.aiStreamMapper.toDomainUsage(result.totalUsage) };
  }

  generateStream(params: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    // The `model` boundary was dropped from the hook lifecycle catalog: model
    // execution no longer emits a distinct lifecycle event. Session/turn events
    // are wrapped by the conversation use-case instead.
    return this.generateStreamInternal(params);
  }

  private async *generateStreamInternal(inputParams: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const params = inputParams;
    const models = this.resolveModelSequence(params.model, params.agent.fallbackModels ?? []);
    this.logger.info(
      `taskId=${params.taskId ?? '<none>'} agent=${params.agent.name} model=${params.model.name} fallbackModels=[${models
        .slice(1)
        .map((model) => model.name)
        .join(', ')}]`,
    );
    const { agent, userSettings, parsedPrompt, history } = params;
    const child = params.childExecution;
    if (child && (child.depth > child.maxDepth || child.depth < 1)) throw new Error('SUBAGENT_MAX_DEPTH');
    const maxChildDepth = child?.maxDepth ?? 3;
    const executionContext: SubagentExecutionContext = {
      workspaceRoot: params.context?.currentPath,
      projectId: params.projectId,
      conversationId: params.conversationId,
      generationRunId: params.generationRunId,
      traceId: params.traceId,
      userProfileId: params.userProfileId,
      currentDepth: child?.depth ?? 0,
      maxDepth: maxChildDepth,
      ancestorDeniedEngines: child?.ancestorDeniedEngines,
    };
    const resolvedCapabilities = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
    const toolAfterPlan = await resolveProjectToolAfterPlan(this.hookConfigurations, params.projectId);
    const customToolResolutions = new Map<string, CustomToolResolution>();
    // Advisor tools are synthetic and stream-intercepted. Derive the tool-name -> advisor binding
    // once so the tool set exposes them and the interception layer can resolve the fixed advisor.
    const advisorBindings = this.buildAdvisorBindings(resolvedCapabilities.toolPermissions);
    const buildTools = async (capabilities: ResolvedAgentCapabilities): Promise<ToolSet> => {
      return child
        ? await child.buildTools()
        : ((await this.toolSetBuilderContract.buildToolSet(capabilities.toolPermissions, {
            engineCapabilities: {
              engineKind: models[0]?.provider?.name?.toLowerCase().includes('local') ? 'fast-local' : 'traditional',
              supportsTools: models[0]?.supportsTools ?? false,
              supportsStructuredToolResults: models[0]?.supportsTools ?? false,
            },
            onCustomToolResolution: (resolution) => customToolResolutions.set(resolution.ref ?? resolution.reasonCode, resolution),
            toolUseMode: AgentCapabilityMode.DIRECT,
            skillUseMode: AgentCapabilityMode.DIRECT,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
            toolExecutionMode: agent.toolExecutionMode ?? ToolExecutionMode.SYNC,
            workspaceCwd: params.context?.currentPath,
            skillRefs: this.getSkillRefs(capabilities.skills),
            attachedSkills: this.getAttachedSkills(capabilities.skills),
            subagentDiscovery: this.buildSubagentDiscovery(
              agent,
              models[0],
              params.userSettings,
              params.memoryContext,
              params.sessionContext,
              params.guideContext,
              params.abortSignal,
              executionContext,
            ),
            subagentToolNames: [...SUBAGENT_TOOL_NAMES],
            advisorBindings,
            currentDepth: 0,
            maxDepth: maxChildDepth,
            abortSignal: params.abortSignal,
            taskContext: params.taskContext,
            conversationId: params.conversationId,
            agentId: params.agentId,
            projectId: params.projectId,
            toolAfterPlan,
            generationRunId: params.generationRunId,
          })) as ToolSet);
    };
    const [promptContext, preBuiltTools, activeProject] = await Promise.all([
      this.buildPromptContext(agent, resolvedCapabilities, params.agencyContext, params.memoryContext, params.conversationContext, params.sessionContext),
      buildTools(resolvedCapabilities),
      this.resolveActiveProject(params.projectId),
    ]);
    const { systemPrompt, instructionBlocks: baseInstructionBlocks } = promptContext;
    const knowledgeBlock = knowledgeInstructionBlock(params.knowledgeContext ?? '');
    const taskMissionBlock = taskMissionInstructionBlock(params.taskMissionContext ?? '');
    const instructionBlocks = [
      lilkaExecutionInstructionBlock({
        agentName: agent.name,
        project: activeProject,
        hasWorkspace: Boolean(params.context?.currentPath),
        workspacePath: params.context?.currentPath,
        toolNames: [],
        toolMode: Object.keys(preBuiltTools).length ? 'progressive' : 'none',
        skillNames: [],
        skillMode: resolvedCapabilities.skills.length ? AgentCapabilityMode.DISCOVERY : 'none',
        mcpNames: [],
        mcpMode: resolvedCapabilities.toolPermissions.some((permission) => permission.mcp) ? AgentCapabilityMode.DISCOVERY : 'none',
        hasKnowledge: Boolean(params.knowledgeContext?.trim()),
        hasUserMemory: Boolean(params.memoryContext?.userMemory),
        hasProjectMemory: Boolean(params.memoryContext?.projectMemory),
      }),
      ...baseInstructionBlocks,
      ...guideInstructionBlocks(params.guideContext),
      ...(taskMissionBlock ? [taskMissionBlock] : []),
      ...(knowledgeBlock ? [knowledgeBlock] : []),
    ];
    const serializedInstructionBlocks = instructionBlocks.map((block) => block.content.trim());
    let lastError: unknown;
    let streamPartIndex = 0;

    for (const [index, model] of models.entries()) {
      const configuredCap = userSettings.contextWindowCapTokens ?? null;
      const effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, configuredCap) ?? undefined;
      const effectiveModel = effectiveContextWindow === model.contextWindow ? model : ({ ...model, contextWindow: effectiveContextWindow } as ModelEntity);
      const state = this.aiStreamMapper.createState();
      state.generationMetrics = new GenerationMetrics();
      // A caller that owns the durable journal also owns the causal identity.
      // UUID fallback keeps standalone adapter consumers backwards compatible.
      const modelCallId = index === 0 && params.modelCallId ? params.modelCallId : randomUUID();
      try {
        const settings = this.toCallSettings(model, agent, userSettings, params.abortSignal);
        if (child?.maxOutputTokens) settings.maxOutputTokens = child.maxOutputTokens;
        const providerOptions = this.buildProviderOptions(model, agent) as SharedV3ProviderOptions;
        const toolOverhead = ActionSurfaceConfigSchema.parse(agent.actionSurface ?? {}).maxActions * 150;
        const historyWindow = this.conversationHistoryWindow.bound({
          history,
          currentPrompt: parsedPrompt,
          model: effectiveModel,
          contextOverhead: [systemPrompt, ...serializedInstructionBlocks, '~'.repeat(toolOverhead), this.stringifyForHistoryBudget(providerOptions)],
        });
        this.logger.info(
          `historyWindow=${JSON.stringify({
            model: model.name,
            inputMessages: history.length,
            sentMessages: historyWindow.length,
          })}`,
        );
        const logicalMessages = this.toModelMessages(parsedPrompt, historyWindow);

        const config = ActionSurfaceConfigSchema.parse(agent.actionSurface ?? {});
        const extensionBindings = (await this.actionSurfaceExtensions?.resolve(agent.id)) ?? [];
        const mcpExpansionBindings = resolveMcpExpansionBindings(resolvedCapabilities.toolPermissions);
        const resolveLiveTools = async () => {
          const available = await buildTools(await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never));
          if (params.streamControls?.toolChoice === 'none') return {};
          const active = params.streamControls?.activeTools;
          return active ? Object.fromEntries(Object.entries(available).filter(([name]) => active.includes(name))) : available;
        };
        const invocation = new SystemOneToolInvocationAdapter();
        const childProgress = new ActionProgressChannel();
        const runtime = createActionSurfaceRuntime({
          system: 'system2',
          config,
          extensionBindings,
          mcpExpansionBindings,
          resolveTools: resolveLiveTools,
          signal: params.abortSignal,
          workspaceRoot: params.context?.currentPath,
          attachedSkills: child ? (child.attachedSkills ?? []) : this.getAttachedSkills(resolvedCapabilities.skills),
          userMessages: parsedPrompt.filter((part) => part.type === 'text').map((part) => part.text),
          invokeTool: async (action, args, toolCallId) => {
            const current = await resolveLiveTools();
            const tool = action.toolName ? current[action.toolName] : undefined;
            if (!tool || !action.toolName) throw new Error('ACTION_TOOL_REMOVED');
            const toolName = action.toolName;
            return invocation.invoke({
              toolName: action.toolName,
              toolCallId,
              args,
              decisionSchema: tool.inputSchema,
              resolveLiveTools,
              signal: params.abortSignal,
              emit: () => {},
              delegate: isStreamInterceptedToolName(action.toolName)
                ? async () => {
                    const stream = this.handleSubagentToolCall(
                      toolName,
                      args,
                      agent,
                      model,
                      userSettings,
                      params.abortSignal,
                      executionContext,
                      advisorBindings,
                      params.memoryContext,
                      params.sessionContext,
                      params.guideContext,
                    );
                    let next = await stream.next();
                    while (!next.done) {
                      childProgress.push(next.value);
                      next = await stream.next();
                    }
                    state.usage = LanguageModelUsageHelper.add(state.usage, next.value.usage);
                    return next.value;
                  }
                : undefined,
            });
          },
        });
        const initialSurface = await runtime.discover();
        await params.onContextReady?.({
          modelInput: {
            systemPrompt,
            instructionContexts: snapshotInstructionBlocks(instructionBlocks),
            messages: logicalMessages,
            actionSurface: initialSurface,
          },
          requestMetadata: {
            modelCallId,
            actionSurface: { system: 'system2', discovery: 'mandatory', config },
            effectivePermissions: { toolPermissionCount: resolvedCapabilities.toolPermissions.length },
          },
        });
        const sdk = await loadAiRuntime();
        const copilot = model.provider?.name === 'github-copilot-account';
        const modelInstance = copilot ? undefined : await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
        const system = [
          systemPrompt,
          ...serializedInstructionBlocks,
          'Select only one action from the current Action Surface. Discovery is mandatory. Never author tool calls. Generated content is produced only after an action is selected.',
        ]
          .filter(Boolean)
          .join('\n\n');
        const beforeRequest = async () => {
          await params.onProviderRequest?.();
          state.generationMetrics?.sent();
        };
        const modelMessages = (payload: unknown): ModelMessage[] => {
          const content = JSON.stringify(payload);
          const window = this.conversationHistoryWindow.bound({
            history,
            currentPrompt: parsedPrompt,
            model: effectiveModel,
            contextOverhead: [system, content, this.stringifyForHistoryBudget(providerOptions)],
          });
          return [...this.toModelMessages(parsedPrompt, window), { role: 'user', content }];
        };
        // Cap retained observation text while preserving the full result in execution history.
        const boundedResults = (results: unknown[]) =>
          results
            .map((result) => {
              const serialized = JSON.stringify(result);
              const limit = Math.min(24000, Math.max(2000, (effectiveContextWindow ?? 32000) * 0.5));
              return serialized.length > limit ? { truncated: true, observation: serialized.slice(0, limit) } : result;
            })
            .slice(-8);
        const structured = async <T extends Record<string, unknown>>(schema: JSONSchema7, payload: unknown): Promise<T> => {
          const prepared = this.aiStreamMapper.prepareProviderPrompt({
            systemPrompt: system,
            instructionBlocks: [],
            messages: modelMessages(payload),
            providerOptions,
            systemMessageMode: resolveSystemMessageMode(model.provider?.name),
          });
          const messages = prepared.messages;
          this.aiStreamMapper.assertWithinPreflightBudget({
            settings,
            model: modelInstance ?? model.name,
            tools: {},
            systemPrompt: prepared.system ?? system,
            instructionBlocks: [],
            messages,
            providerOptions,
            contextWindow: effectiveContextWindow,
          });
          await beforeRequest();
          const sdkPrompt = {
            messages,
            ...(prepared.system ? { system: prepared.system } : {}),
            providerOptions: prepared.providerOptions?.providerOptions as SharedV3ProviderOptions | undefined,
          };
          if (copilot) {
            let output = '';
            for await (const part of this.githubCopilotStream.stream({
              model: model.name,
              messages,
              systemPrompt: `${system}\nReturn only a JSON object conforming to: ${JSON.stringify(schema)}`,
              instructionBlocks: [],
              tools: {},
              workingDirectory: params.context?.currentPath,
              abortSignal: params.abortSignal,
            })) {
              state.generationMetrics?.capture(part);
              if (part.type === 'text-delta') output += part.text;
              if (part.type === 'finish') state.usage = LanguageModelUsageHelper.add(state.usage, this.aiStreamMapper.toDomainUsage(part.totalUsage));
              if (part.type === 'error') throw part.error;
            }
            const value: unknown = JSON.parse(output);
            if (!new Ajv({ strict: false, validateFormats: false }).validate(schema, value)) throw new Error('ACTION_MODEL_OUTPUT_INVALID');
            return value as T;
          }
          if (!modelInstance) throw new Error('ACTION_MODEL_UNAVAILABLE');
          const response = await sdk.generateText({
            ...settings,
            model: modelInstance,
            ...sdkPrompt,
            output: sdk.Output.object({ schema: sdk.jsonSchema<T>(schema) }),
          });
          state.usage = LanguageModelUsageHelper.add(state.usage, this.aiStreamMapper.toDomainUsage(response.totalUsage));
          return response.output;
        };
        const adapter = this;
        const stream = runSurfaceSystemTwo(
          runtime,
          {
            requireAction: params.streamControls?.toolChoice === 'required',
            deferExecution: child?.delegation === 'caller' ? (action) => Boolean(action.toolName && isStreamInterceptedToolName(action.toolName)) : undefined,
            choose: async (surface, options, results) =>
              (
                await structured<{ choice: string }>(
                  {
                    type: 'object',
                    properties: { choice: { type: 'string', enum: options.map((option) => option.id) } },
                    required: ['choice'],
                    additionalProperties: false,
                  },
                  { observation: surface.observations, actions: options, results: boundedResults(results) },
                )
              ).choice,
            generate: async (action, results) =>
              structured<Record<string, unknown>>(
                {
                  type: 'object',
                  properties: action.generatedFields,
                  required: Object.keys(action.generatedFields),
                  additionalProperties: false,
                },
                {
                  selectedAction: action,
                  results: boundedResults(results),
                  instruction: 'Produce only declared generated fields. Fixed arguments cannot be changed.',
                },
              ),
            respond: async function* (results) {
              const prepared = adapter.aiStreamMapper.prepareProviderPrompt({
                systemPrompt: system,
                instructionBlocks: [],
                messages: modelMessages({
                  results: boundedResults(results),
                  instruction: 'Respond to the user using these observations. Do not claim unexecuted actions succeeded.',
                }),
                providerOptions,
                systemMessageMode: resolveSystemMessageMode(model.provider?.name),
              });
              const messages = prepared.messages;
              adapter.aiStreamMapper.assertWithinPreflightBudget({
                settings,
                model: modelInstance ?? model.name,
                tools: {},
                systemPrompt: prepared.system ?? system,
                instructionBlocks: [],
                messages,
                providerOptions,
                contextWindow: effectiveContextWindow,
              });
              await beforeRequest();
              const fullStream = copilot
                ? adapter.githubCopilotStream.stream({
                    model: model.name,
                    messages,
                    systemPrompt: system,
                    instructionBlocks: [],
                    tools: {},
                    workingDirectory: params.context?.currentPath,
                    abortSignal: params.abortSignal,
                  })
                : modelInstance
                  ? sdk.streamText({
                      ...settings,
                      model: modelInstance,
                      messages,
                      ...(prepared.system ? { system: prepared.system } : {}),
                      providerOptions: prepared.providerOptions?.providerOptions as SharedV3ProviderOptions | undefined,
                    }).fullStream
                  : undefined;
              if (!fullStream) throw new Error('ACTION_MODEL_UNAVAILABLE');
              for await (const part of fullStream) {
                state.generationMetrics?.capture(part);
                if (part.type === 'text-delta') yield { type: 'text-delta', text: part.text };
                if (part.type === 'reasoning-delta') yield { type: 'reasoning-delta', text: part.text };
                if (part.type === 'finish') state.usage = LanguageModelUsageHelper.add(state.usage, adapter.aiStreamMapper.toDomainUsage(part.totalUsage));
                if (part.type === 'finish-step') state.providerMetadata = { ...state.providerMetadata, ...part.providerMetadata };
                if (part.type === 'error') throw part.error;
              }
            },
          },
          child ? Math.min(config.maxSteps, child.maxToolSteps) : config.maxSteps,
          params.abortSignal,
        );
        const progressStream = streamActionProgress(stream, childProgress);
        let next = await progressStream.next();
        while (!next.done) {
          state.streamParts.push({ ...next.value, occurredAt: new Date().toISOString() });
          if (next.value.type !== 'action-surface') {
            const log = this.logRedactor.formatChunk(next.value as TextStreamPart<ToolSet>);
            if (log) this.logger.info(log);
          }
          await params.onStreamPart?.(next.value, `${modelCallId}:${traceSourceReference(next.value, streamPartIndex++)}`, {
            attempt: index + 1,
            modelId: model.id,
            modelName: model.name,
            modelCallId,
          });
          yield next.value;
          next = await progressStream.next();
        }
        state.accumulatedText = next.value.text;
        this.assertMeaningfulGeneration(params, agent, state);
        return {
          ...next.value,
          streamParts: state.streamParts,
          usage: state.usage,
          providerMetadata: { ...state.providerMetadata, ...next.value.providerMetadata, lilkaGenerationMetrics: state.generationMetrics?.result() },
        };
      } catch (error) {
        lastError = error instanceof AiModelFallbackError ? error.originalError : error;
        if (!state.streamParts.some((part) => part.type === 'tool-result') && this.canTryNextModel(error, index, models.length)) {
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
        throw lastError instanceof Error ? lastError : new Error(AiAdapter.rateLimitErrorMessage(lastError), { cause: lastError });
      }
    }

    throw lastError instanceof Error ? lastError : new Error(AiAdapter.rateLimitErrorMessage(lastError));
  }

  /** Builds the tool-name -> advisor binding from the agent's granted advisor permissions. */
  private buildAdvisorBindings(
    permissions: ResolvedAgentCapabilities['toolPermissions'],
  ): Record<string, { advisorAgentId: string; advisorName: string; advisorPolicy?: AdvisorPolicy | null }> {
    const advisors = permissions
      .filter((permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId)
      .map((permission) => ({
        id: permission.advisorAgentId as string,
        name: permission.advisorAgent?.name ?? 'advisor',
        advisorPolicy: permission.advisorPolicy,
      }));
    if (advisors.length === 0) return {};
    const names = advisorToolNamesFor(advisors);
    const bindings: Record<string, { advisorAgentId: string; advisorName: string; advisorPolicy?: AdvisorPolicy | null }> = {};
    for (const advisor of advisors) {
      const toolName = names.get(advisor.id);
      if (toolName) bindings[toolName] = { advisorAgentId: advisor.id, advisorName: advisor.name, advisorPolicy: advisor.advisorPolicy };
    }
    return bindings;
  }

  private async *handleSubagentToolCall(
    toolName: string,
    input: unknown,
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    advisorBindings?: Record<string, { advisorAgentId: string; advisorName: string; advisorPolicy?: AdvisorPolicy | null }>,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
  ): AsyncGenerator<MessageStreamChunk, SubagentGenerationResult, unknown> {
    return yield* new AgentToolInvocationAdapter(this.advisorExecutor, this.subagentExecutor).invoke({
      toolName,
      input,
      agent,
      model,
      userSettings,
      abortSignal,
      executionContext,
      advisorBindings,
      memoryContext,
      sessionContext,
      guideContext,
    });
  }

  private async buildPromptContext(
    agent: AgentEntity,
    _resolvedCapabilities: ResolvedAgentCapabilities,
    agencyContext?: string,
    memoryContext?: MemoryContextBundle,
    conversationContext?: string,
    sessionContext?: string,
  ): Promise<{ systemPrompt: string; instructionBlocks: InstructionBlock[] }> {
    const operational = [
      agent.toolExecutionMode === ToolExecutionMode.ASYNC ? BACKGROUND_PROCESS_SECTION : '',
      'Capabilities are exposed only through mandatory Action Surface discovery. Select one offered action using choice. The runtime binds its arguments; System 2 may generate only the declared content fields after selection.',
      agencyContext?.trim() || '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const skillBlocks: InstructionBlock[] = [];
    const instructionBlocks: InstructionBlock[] = [
      ...(operational ? [{ source: 'operational' as const, content: operational }] : []),
      ...skillBlocks,
      ...memoryInstructionBlocks(memoryContext),
      ...(() => {
        const block = projectInstructionsInstructionBlock(sessionContext ?? '');
        return block ? [block] : [];
      })(),
      ...(conversationContext?.trim() ? [{ source: 'conversation' as const, content: this.formatConversationContext(conversationContext) }] : []),
    ];

    return {
      systemPrompt: agent.systemPrompt || '',
      instructionBlocks,
    };
  }

  private buildProviderOptions(model: ModelEntity, agent?: AgentEntity): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    const providerName = model.provider?.name?.toLowerCase();
    const existing = (options.providerOptions ?? {}) as Record<string, unknown>;

    if (providerName === 'openrouter' && this.isReasoningModel(model.name)) {
      // biome-ignore lint/style/useNamingConvention: OpenRouter provider option uses its documented wire key
      existing.openrouter = { reasoning: { max_tokens: 256 } };
    }

    if (agent?.reasoningEffort != null && providerName !== ProviderName.APPLE_INTELLIGENCE) {
      existing.openai = { ...((existing.openai as Record<string, unknown>) ?? {}), reasoningEffort: agent.reasoningEffort };
      existing.anthropic = { ...((existing.anthropic as Record<string, unknown>) ?? {}), reasoningEffort: agent.reasoningEffort };
    }

    if (Object.keys(existing).length > 0) options.providerOptions = existing;

    return options;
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
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): SubagentDiscoveryContext {
    return {
      depth: (executionContext?.currentDepth ?? 0) + 1,
      executeSubagent: async (toolName, args) => {
        if (toolName === 'ask_advisor') {
          const advisorStream = this.advisorExecutor.consultAdvisorStream({
            callerAgent: agent,
            advisorRef: { id: args.advisorId ? String(args.advisorId) : undefined, name: args.advisorName ? String(args.advisorName) : undefined },
            question: String(args.question ?? ''),
            context: args.context !== undefined ? String(args.context) : undefined,
            depth: (executionContext?.currentDepth ?? 0) + 1,
            userSettings,
            abortSignal,
            executionContext,
          });
          let next = await advisorStream.next();
          while (!next.done) next = await advisorStream.next();
          return next.value ?? { text: '' };
        }
        const stream =
          toolName === 'spawn_subagent'
            ? this.subagentExecutor.executeSubagentStream({
                parentAgent: agent,
                model,
                prompt: String(args.prompt ?? ''),
                systemPrompt: String(args.systemPrompt ?? ''),
                depth: (executionContext?.currentDepth ?? 0) + 1,
                userSettings,
                memoryContext,
                sessionContext,
                guideContext,
                abortSignal,
                executionContext,
              })
            : this.subagentExecutor.executeTeamStream({
                parentAgent: agent,
                model,
                objective: String(args.objective ?? ''),
                suggestedTasks: Array.isArray(args.suggestedTasks) ? args.suggestedTasks.map(String) : [],
                leaderSystemPrompt: String(args.leaderSystemPrompt ?? ''),
                depth: (executionContext?.currentDepth ?? 0) + 1,
                userSettings,
                memoryContext,
                sessionContext,
                guideContext,
                abortSignal,
                executionContext,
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

  private toCallSettings(model: ModelEntity, agent: AgentEntity | undefined, userSettings: UserSettingsEntity, abortSignal?: AbortSignal): CallSettings {
    // Local inference speed is hardware/model dependent and can legitimately
    // spend minutes producing reasoning before visible text. A fixed wall-clock
    // timeout aborts healthy LM Studio streams; the caller's cancellation signal
    // remains attached so Stop and task cancellation still work.
    // Stream liveness is enforced by the orchestration layer as a resettable
    // idle timeout. A wall-clock timeout here would abort healthy long streams.
    return applyAiCallSettingsPolicy(model, {
      temperature: this.optionalNumber(agent?.temperature ?? userSettings.defaultTemperature),
      topP: this.optionalNumber(agent?.topP ?? userSettings.defaultTopP),
      presencePenalty: this.optionalNumber(agent?.presencePenalty ?? userSettings.defaultPresencePenalty),
      frequencyPenalty: this.optionalNumber(agent?.frequencyPenalty ?? userSettings.defaultFrequencyPenalty),
      abortSignal: this.buildAbortSignal(undefined, abortSignal),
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
        return [{ role: 'user', content: msg.input } as ModelMessage, ...this.toAssistantHistoryMessages(msg)];
      }

      if (msg.output) {
        return this.toAssistantHistoryMessages(msg);
      }

      const content = Array.isArray(msg.content)
        ? msg.content.map((part) => {
            if (part.type === 'file') {
              return { type: 'text', text: this.formatFileAsText(part as ParsedFilePrompt, true) };
            }
            if (part.type === 'text' && typeof part.text === 'string') return { type: 'text', text: part.text };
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

    const currentContent = currentPrompt.map((part) => {
      if (part.type === 'text') return { type: 'text', text: part.text };
      if (part.delivery === 'native' && part.dataUrl) {
        if (part.mediaType.startsWith('image/')) return { type: 'image', image: part.dataUrl, mediaType: part.mediaType };
        return { type: 'file', data: part.dataUrl, mediaType: part.mediaType, filename: part.name };
      }
      return { type: 'text', text: this.formatFileAsText(part) };
    });
    const currentMessage = {
      role: 'user',
      content: currentContent.length === 1 && currentContent[0]?.type === 'text' ? currentContent[0].text : currentContent,
    } as ModelMessage;

    return [...historyMessages, currentMessage];
  }

  /**
   * Rebuild a persisted assistant turn as protocol-native messages. Tool calls
   * and their results must retain their own assistant/tool roles; flattening
   * them into assistant prose changes the conversation and makes follow-up
   * generations unable to reason about work already performed.
   */
  private toAssistantHistoryMessages(message: MessageEntity): ModelMessage[] {
    const visibleText = formatAssistantHistoryContent(message);
    const streamParts = Array.isArray(message.streamParts) ? message.streamParts : [];
    if (streamParts.length === 0) {
      const reasoning = formatAssistantHistoryReasoning(message);
      return [
        {
          role: 'assistant',
          content: reasoning ? [{ type: 'reasoning', text: reasoning }, ...(visibleText ? [{ type: 'text' as const, text: visibleText }] : [])] : visibleText,
        } as ModelMessage,
      ];
    }

    const resultByCallId = new Map<string, { toolName: string; output: { type: 'text' | 'error-text'; value: string } }>();
    for (const part of streamParts) {
      if (part.type !== 'tool-result' && part.type !== 'tool-error') continue;
      const toolCallId = typeof part.toolCallId === 'string' ? part.toolCallId : '';
      const toolName = typeof part.toolName === 'string' ? part.toolName : '';
      if (!toolCallId || !toolName) continue;
      const rawOutput = part.type === 'tool-result' ? part.output : part.error;
      resultByCallId.set(toolCallId, {
        toolName,
        output: {
          type: part.type === 'tool-result' ? 'text' : 'error-text',
          value: this.serializeHistoryToolOutput(rawOutput),
        },
      });
    }

    const messages: ModelMessage[] = [];
    const assistantParts: Array<Record<string, unknown>> = [];
    let hasVisibleTextPart = false;
    const appendTextPart = (type: 'text' | 'reasoning', text: string) => {
      if (!text) return;
      const previous = assistantParts.at(-1);
      if (previous?.type === type && typeof previous.text === 'string') {
        previous.text += text;
      } else {
        assistantParts.push({ type, text });
      }
    };
    const flushAssistant = () => {
      if (assistantParts.length === 0) return;
      messages.push({ role: 'assistant', content: assistantParts.splice(0) } as ModelMessage);
    };

    for (const part of streamParts) {
      if (part.type === 'reasoning-delta' || part.type === 'reasoning') {
        const text = part.text ?? part.textDelta ?? part.delta;
        if (typeof text === 'string') appendTextPart('reasoning', text);
        continue;
      }
      if (part.type === 'text-delta') {
        const text = part.text ?? part.textDelta ?? part.delta;
        if (typeof text === 'string') {
          hasVisibleTextPart = true;
          appendTextPart('text', text);
        }
        continue;
      }
      if (part.type !== 'tool-call') continue;

      const toolCallId = typeof part.toolCallId === 'string' ? part.toolCallId : '';
      const toolName = typeof part.toolName === 'string' ? part.toolName : '';
      const result = resultByCallId.get(toolCallId);
      // Provider protocols reject dangling tool calls. Keep only complete,
      // correlated call/result pairs in replayed history.
      if (!toolCallId || !toolName || !result || result.toolName !== toolName) continue;
      assistantParts.push({ type: 'tool-call', toolCallId, toolName, input: part.input ?? {} });
      flushAssistant();
      messages.push({
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId, toolName, output: result.output }],
      } as ModelMessage);
    }

    if (!hasVisibleTextPart && visibleText) appendTextPart('text', visibleText);
    flushAssistant();

    if (messages.length > 0) return messages;
    return [{ role: 'assistant', content: visibleText } as ModelMessage];
  }

  private serializeHistoryToolOutput(value: unknown): string {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value ?? null);
    } catch {
      return String(value);
    }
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

  private isReasoningModel(modelName: string): boolean {
    return /(thinking|reasoning|deepseek-r1|qwen3|gpt-5|sonar-reasoning|kimi-k2)/i.test(modelName);
  }

  private async resolveActiveProject(projectId?: string): Promise<{ name: string; description?: string | null } | null> {
    if (!projectId || !this.moduleRef) return null;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      const project = await projects.findById(projectId);
      return project ? { name: project.name, description: project.description } : null;
    } catch {
      return null;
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

  private canTryNextModel(error: unknown, index: number, modelCount: number): boolean {
    if (index >= modelCount - 1) return false;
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
    if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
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

    const streamError = this.extractStreamErrorMessage(state);
    if (streamError) throw new Error(`Agent "${agent.name}" failed: ${streamError}`);
    if (
      params.childExecution?.delegation === 'caller' &&
      state.streamParts.some(
        (part) =>
          part.type === 'tool-call' &&
          typeof part.toolName === 'string' &&
          ['submit_result', 'ask_parent', 'delegate_task', 'spawn_subagent', 'spawn_team'].includes(part.toolName),
      )
    )
      return;
    if (state.accumulatedText.trim().length === 0) {
      const streamError = this.extractStreamErrorMessage(state);
      if (streamError) {
        throw new Error(`Agent "${agent.name}" failed: ${streamError}`);
      }

      // An acknowledged route is the step's output; it no longer needs an
      // additional prose generation. Keep earlier tool failures in the trace,
      // while durable curation/provider coverage still determines batch status.
      if (
        params.taskId &&
        state.streamParts.some(
          (part) => part.type === 'tool-call' && part.toolName === 'send_task' && hasSuccessfulCorrelatedToolResult(state.streamParts, part, 'send_task'),
        )
      )
        return;

      const toolError = this.extractFailedToolMessage(state);
      if (toolError) {
        throw new Error(toolError);
      }

      // Tool-only turns are valid when the tool call itself is the result.
      if (this.hasMeaningfulStreamOutput(state)) return;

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

  private formatConversationContext(conversationContext?: string): string {
    const trimmed = conversationContext?.trim();
    if (!trimmed) return '';
    return trimmed;
  }
}
