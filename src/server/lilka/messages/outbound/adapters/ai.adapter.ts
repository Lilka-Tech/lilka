import { createHash, randomUUID } from 'node:crypto';
import type { SharedV3ProviderOptions } from '@ai-sdk/provider';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { CallSettings, ModelMessage, TextStreamPart, ToolSet } from 'ai';
import Ajv from 'ajv';
import type { JSONSchema7 } from 'json-schema';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { resolveAgentCapabilityMode, resolveAgentToolUseMode } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { BACKGROUND_PROCESS_SECTION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { EMPTY_TOOL_AFTER_PLAN } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { traceSourceReference } from '@/server/lilka/messages/journal/domain/services/trace-source-reference';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { RuntimeCatalogPolicy } from '@/server/lilka/tools/domain/services/runtime-catalog-policy.service';
import { pruneStreamChunk } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import type { CustomToolResolution } from '@/server/lilka/tools/domain/types/tool.types';
import { isExecuteToolsCodeModeInput } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isLilkaHeadless } from '@/server/shared/helpers/cli-runtime-flags.helper';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { isGenerationBlocked } from '@/server/shared/modules/ai/generation-execution-policy';
import { a2uiGenerativeInstructionBlock } from '@/server/shared/prompts/a2ui-generative.prompt';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import {
  type AssistantGenerationResult,
  type AttachedSkillMetadata,
  type DomainLanguageModelUsage,
  isStreamInterceptedToolName,
  isSubagentMessageToolName,
  isSubagentToolAvailable,
  type MessageStreamChunk,
  type ParsedUserPrompt,
  SKILL_ACCESS_TOOL_NAMES,
  type StoredStreamPart,
  SUBAGENT_TOOL_NAMES,
  type SubagentDiscoveryContext,
  type SubagentGenerationResult,
  type SubagentRole,
} from '@/server/shared/types/message-generation.type';
import { readSubagentControl } from '@/server/shared/types/subagent-control';
import type { UUID } from '@/server/shared/types/uuid';
import { resolveAutoExposedCapabilityTools } from '@/shared/models/model-pipeline-tasks';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { SubagentMessageDispatcherContract } from '../../domain/contracts/subagent-message-dispatcher.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { A2uiResponseStreamService } from '../../domain/services/a2ui-response-stream.service';
import { admissionJournalFor } from '../../domain/services/admission-journal';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks, explicitSkillDelivery } from '../../domain/services/capability-context';
import { readCodeModeEvent, withCodeModeParent } from '../../domain/services/code-mode-stream.helper';
import { resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import { ConversationHistoryWindowService } from '../../domain/services/conversation-history-window.service';
import { CrossHarnessDelegationService } from '../../domain/services/cross-harness-delegation.service';
import { admittedLanguageModel } from '../../domain/services/execution-admission';
import { GenerationMetrics } from '../../domain/services/generation-metrics';
import { HistoryPruningProjectionService } from '../../domain/services/history-pruning-projection.service';
import {
  type InstructionBlock,
  knowledgeInstructionBlock,
  lilkaExecutionInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
  resolveSystemMessageMode,
  snapshotInstructionBlocks,
  taskMissionInstructionBlock,
} from '../../domain/services/instruction-context';
import { JournalRetainedParts } from '../../domain/services/journal-transcript-retention';
import { formatAssistantHistoryContent, formatAssistantHistoryReasoning } from '../../domain/services/message-history-context.service';
import {
  type MidGenerationCompactionInput,
  type MidGenerationCompactionResult,
  MidGenerationCompactionService,
} from '../../domain/services/mid-generation-compaction.service';
import { allowsStationTool, stationCapabilities } from '../../domain/services/station-harness';
import { drainSubagentStream, readSubagentEvent } from '../../domain/services/subagent-discovery.helper';
import { hasSuccessfulSendTaskHandoff } from '../../domain/services/task-control-tool-result';
import type { ToolLoopGuardDiagnostics } from '../../domain/services/tool-loop-guard';
import { AiStreamMapper, type AiStreamState, type ContextCompactionActivityEvent } from '../mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '../services/ai-stream-log-redactor.service';
import { AgentToolInvocationAdapter } from './agent-tool-invocation.adapter';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';

type GenerateStreamParams = Parameters<AiContract['generateStream']>[0];

type ToolContextSnapshot = {
  description?: string;
  parameters?: unknown;
  inputSchema?: unknown;
};

type ParsedFilePrompt = Extract<ParsedUserPrompt, { type: 'file' }>;

const PROGRESSIVE_DISCOVERY_TOOL_NAMES = new Set(['list_tools', 'search_tools', 'execute_tools', 'execute_tool']);

function resolveExecutionToolMode(preBuiltTools: ToolSet, agentToolUseMode?: AgentCapabilityMode | null): 'direct' | 'progressive' | 'tool_names' | 'none' {
  const names = Object.keys(preBuiltTools);
  if (names.length === 0) return 'none';
  if (!names.some((name) => PROGRESSIVE_DISCOVERY_TOOL_NAMES.has(name))) return 'direct';
  return resolveAgentToolUseMode(agentToolUseMode) === AgentCapabilityMode.TOOL_NAMES ? 'tool_names' : 'progressive';
}

function asInputRecord(input: unknown): Record<string, unknown> | null {
  return input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
}

function isExecuteToolsCodeMode(record: Record<string, unknown> | null): boolean {
  return isExecuteToolsCodeModeInput(record);
}

function isCodeModeToolCall(toolName: string, input: unknown): boolean {
  if (toolName === 'execute') return true;
  const record = asInputRecord(input);
  if (toolName === 'execute_tools') return isExecuteToolsCodeMode(record);
  return toolName === 'execute_tool' && record?.name === 'execute';
}

const LINE_RUN_TERMINAL_ACTIONS = new Set(['finished', 'failed', 'cancelled']);

function isPreliminaryLineRunTerminal(output: unknown): boolean {
  const record = asInputRecord(output);
  return Boolean(record && record.entity === 'line_run' && typeof record.action === 'string' && LINE_RUN_TERMINAL_ACTIONS.has(record.action));
}

function shouldSkipPreliminaryToolResult(chunk: Extract<TextStreamPart<ToolSet>, { type: 'tool-result' }>, codeModeParentIds: ReadonlySet<string>): boolean {
  if (!chunk.preliminary) return false;
  return codeModeParentIds.has(chunk.toolCallId) || isPreliminaryLineRunTerminal(chunk.output);
}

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
    private readonly a2uiResponseStream: A2uiResponseStreamService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() @InjectDataSource() private readonly admissionDataSource?: DataSource,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly midGenerationCompaction?: MidGenerationCompactionService,
    @Optional() private readonly toolRegistry?: ToolRegistryContract,
    @Optional() private readonly curationTaskToolPolicy?: CurationTaskToolPolicyService,
    @Optional() private readonly historyPruning?: HistoryPruningProjectionService,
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
    const settings = this.toCallSettings(input.agent, input.userSettings, input.signal);
    const options = this.buildProviderOptions(input.model, input.agent) as SharedV3ProviderOptions;
    const prompt = this.aiStreamMapper.prepareProviderPrompt({
      systemPrompt,
      instructionBlocks: [],
      providerOptions: options,
      systemMessageMode: resolveSystemMessageMode(input.model.provider?.name),
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            request: input.userMessages,
            selectedAction: input.action,
            observations: input.observations,
          }),
        },
      ],
    });
    const contextWindow = resolveEffectiveContextWindow(input.model.contextWindow, input.userSettings.contextWindowCapTokens ?? null) ?? undefined;
    const copilot = input.model.provider?.name === 'github-copilot-account';
    const baseModel = copilot ? undefined : await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(input.model));
    const model = baseModel
      ? (admittedLanguageModel(baseModel as object, {
          team: input.agent.id,
          provider: input.model.provider?.id ?? input.model.provider?.name ?? input.model.id,
          signal: input.signal,
          beforeDispatch: input.onProviderRequest,
          journal: admissionJournalFor(this.admissionDataSource),
        }) as typeof baseModel)
      : undefined;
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
        admissionTeamId: input.agent.id,
        onProviderRequest: input.onProviderRequest,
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
      output: sdk.Output.object({
        schema: sdk.jsonSchema<Record<string, unknown>>(schema),
      }),
    });
    return {
      fields: result.output,
      usage: this.aiStreamMapper.toDomainUsage(result.totalUsage),
    };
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
    const maxChildDepth = child?.maxDepth ?? params.subagentExecutionContext?.maxDepth ?? 3;
    const executionContext: SubagentExecutionContext = {
      ...params.subagentExecutionContext,
      admissionTeamId: params.subagentExecutionContext?.admissionTeamId ?? params.generationRunId ?? params.conversationId ?? agent.id,
      workspaceRoot: params.context?.currentPath,
      projectId: params.projectId,
      conversationId: params.conversationId,
      generationRunId: params.generationRunId,
      traceId: params.traceId,
      userProfileId: params.userProfileId ?? resolvePrivateMemoryPrincipal(userSettings),
      currentDepth: child?.depth ?? params.subagentExecutionContext?.currentDepth ?? 0,
      maxDepth: maxChildDepth,
      ancestorDeniedEngines: child?.ancestorDeniedEngines ?? params.subagentExecutionContext?.ancestorDeniedEngines,
      agentPath: [...new Set([...(child?.agentPath ?? params.subagentExecutionContext?.agentPath ?? []), agent.id])],
    };
    const compressionEnabled = !child;
    const resolvedCapabilities = stationCapabilities(await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never), params.stationHarness);
    const toolAfterPlan = EMPTY_TOOL_AFTER_PLAN;
    const customToolResolutions = new Map<string, CustomToolResolution>();
    const discoveredCatalogTools = new Map<string, string>();
    // Advisor tools are synthetic and stream-intercepted. Derive the tool-name -> advisor binding
    // once so the tool set exposes them and the interception layer can resolve the fixed advisor.
    const advisorBindings = this.buildAdvisorBindings(resolvedCapabilities.toolPermissions);
    const authoredArguments = new Map<string, { toolName: string; input: Record<string, unknown> }>();
    const buildTools = async (capabilities: ResolvedAgentCapabilities): Promise<ToolSet> => {
      const built = child
        ? await child.buildTools()
        : ((await this.toolSetBuilderContract.buildToolSet(capabilities.toolPermissions, {
            stationHarness: params.stationHarness,
            memoryPrincipal: executionContext.userProfileId,
            activeModel: models[0]?.provider
              ? {
                  id: models[0].id,
                  name: models[0].name,
                  provider: {
                    name: models[0].provider.name,
                    apiKey: models[0].provider.apiKey ?? '',
                    baseUrl: models[0].provider.baseUrl ?? '',
                    authFields: models[0].provider.authFields ?? [],
                    configurationRequired: models[0].provider.configurationRequired,
                  },
                }
              : null,
            agentName: agent.name,
            agentCapabilityModels: agent.capabilityModels ?? null,
            actor: {
              kind: params.parentConversationId || (executionContext.currentDepth ?? 0) > 0 ? 'subagent' : 'agent',
              id: agent.id,
              name: agent.name,
              depth: executionContext.currentDepth ?? 0,
            },
            engineCapabilities: {
              engineKind: models[0]?.provider?.name?.toLowerCase().includes('local') ? 'fast-local' : 'traditional',
              supportsTools: models[0]?.supportsTools ?? false,
              supportsStructuredToolResults: models[0]?.supportsTools ?? false,
            },
            onCustomToolResolution: (resolution) => customToolResolutions.set(resolution.ref ?? resolution.reasonCode, resolution),
            onDiscoveryCatalogTools: (entries) => {
              for (const entry of entries) {
                if (entry.name) discoveredCatalogTools.set(entry.name, entry.group);
              }
            },
            toolUseMode: resolveAgentToolUseMode(agent.toolUseMode),
            skillUseMode: resolveAgentCapabilityMode(agent.skillUseMode),
            mcpUseMode: resolveAgentCapabilityMode(agent.mcpUseMode),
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
              params.abortSignal,
              executionContext,
            ),
            // GitHub Copilot streams reject declaration-only tools (advisor/subagent tools are
            // intercepted, never executed by the registry), so do not expose them to a Copilot caller.
            subagentToolNames: models[0]?.provider?.name === 'github-copilot-account' ? [] : [...SUBAGENT_TOOL_NAMES],
            advisorBindings: models[0]?.provider?.name === 'github-copilot-account' ? {} : advisorBindings,
            currentDepth: executionContext.currentDepth ?? 0,
            maxDepth: maxChildDepth,
            hasParentConversation: Boolean(params.parentConversationId),
            abortSignal: params.abortSignal,
            taskContext: params.taskContext,
            conversationId: params.conversationId,
            agentId: params.agentId,
            projectId: params.projectId,
            toolAfterPlan,
            generationRunId: params.generationRunId,
          })) as ToolSet);

      if (
        !child &&
        !params.taskContext?.agencyId &&
        models[0]?.interactionKind !== 'choice' &&
        models[0]?.provider?.name !== 'github-copilot-account' &&
        this.moduleRef
      ) {
        let crossHarness: CrossHarnessDelegationService | undefined;
        try {
          crossHarness = this.moduleRef.get(CrossHarnessDelegationService, { strict: false });
        } catch {
          crossHarness = undefined;
        }
        if (crossHarness) {
          const delegationTools = await crossHarness.buildDelegationTools({
            callerAgent: agent,
            projectId: params.projectId as UUID | undefined,
            conversationId: params.conversationId as UUID | undefined,
            workspaceContext: params.context,
            currentDepth: executionContext.currentDepth ?? 0,
            maxDepth: maxChildDepth,
            disableSelfDelegation: executionContext.disableSelfDelegation,
            abortSignal: params.abortSignal,
          });
          Object.assign(built, delegationTools);
        }
      }
      return built;
    };
    const includeA2ui =
      !params.taskContext &&
      !child &&
      !(params.subagentExecutionContext?.currentDepth && params.subagentExecutionContext.currentDepth > 0) &&
      !isLilkaHeadless() &&
      agent.generativeUiEnabled !== false;
    const [promptContext, preBuiltTools, activeProject, activeRemoteBranchSession, curationAllowed] = await Promise.all([
      this.buildPromptContext(
        params.stationHarness?.toolNames ? { ...agent, capabilityModels: null } : agent,
        resolvedCapabilities,
        params.agencyContext,
        params.memoryContext,
        params.conversationContext,
        params.sessionContext,
        parsedPrompt
          .filter((part) => part.type === 'text')
          .map((part) => (part as { text: string }).text)
          .join('\n'),
        explicitSkillDelivery(parsedPrompt).skillIds,
        includeA2ui,
      ),
      buildTools(resolvedCapabilities),
      this.resolveActiveProject(params.projectId),
      this.remoteGitBranches?.getActiveSession({
        conversationId: params.conversationId,
        taskId: params.taskId,
      }) ?? Promise.resolve(null),
      this.resolveCurationAllowedTools(params.taskContext?.taskId),
    ]);
    const discoveryCatalog = resolveEffectiveDiscoveryCatalog({
      stationHarness: params.stationHarness,
      resolvedCapabilities,
      preBuiltTools,
      customToolResolutions,
      discoveredCatalogTools,
      curationAllowed,
      isCopilotProvider: models[0]?.provider?.name === 'github-copilot-account',
      subagentContext: {
        currentDepth: executionContext.currentDepth ?? 0,
        maxDepth: maxChildDepth,
        subagentRole: child?.role === 'team-leader' || child?.role === 'worker' ? child.role : undefined,
        hasParentConversation: Boolean(params.parentConversationId),
      },
      toolRegistry: this.resolveToolRegistry(),
    });
    const effectiveSkills = curationAllowed ? [] : this.getAttachedSkills(resolvedCapabilities.skills).map((skill) => skill.name);
    const effectiveMcps = curationAllowed
      ? []
      : resolvedCapabilities.toolPermissions.filter((permission) => permission.mcp).map((permission) => permission.mcp?.name ?? '');
    const { systemPrompt, instructionBlocks: baseInstructionBlocks } = promptContext;
    const knowledgeBlock = knowledgeInstructionBlock(params.knowledgeContext ?? '');
    const taskMissionBlock = taskMissionInstructionBlock(params.taskMissionContext ?? '');
    const instructionBlocks = [
      lilkaExecutionInstructionBlock({
        agentName: agent.name,
        project: activeProject,
        hasWorkspace: Boolean(activeRemoteBranchSession || params.context?.currentPath),
        workspacePath: activeRemoteBranchSession ? undefined : params.context?.currentPath,
        activeGitBranch: activeRemoteBranchSession?.branch ?? null,
        toolNames: Object.keys(preBuiltTools),
        discoverableToolGroups: discoveryCatalog.discoverableToolGroups,
        permittedToolNames: discoveryCatalog.permittedToolNames,
        isLineWorkStation: Boolean(params.taskContext?.agencyId),
        isAcpProvider: false,
        toolMode: resolveExecutionToolMode(preBuiltTools, agent.toolUseMode),
        skillNames: effectiveSkills,
        skillMode: effectiveSkills.length ? (agent.injectSkillMarkdown ? 'direct' : 'progressive') : 'none',
        mcpNames: effectiveMcps,
        mcpMode: effectiveMcps.length ? 'progressive' : 'none',
        hasKnowledge: Boolean(params.knowledgeContext?.trim()),
        hasUserMemory: Boolean(params.memoryContext?.userMemory),
        hasProjectMemory: Boolean(params.memoryContext?.projectMemory),
      }),
      ...baseInstructionBlocks,
      ...(taskMissionBlock ? [taskMissionBlock] : []),
      ...(knowledgeBlock ? [knowledgeBlock] : []),
    ];
    const serializedInstructionBlocks = instructionBlocks.map((block) => block.content.trim());
    let lastError: unknown;
    let streamPartIndex = 0;

    for (const [index, model] of models.entries()) {
      const configuredCap = userSettings.contextWindowCapTokens ?? null;
      const effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, configuredCap) ?? undefined;
      const effectiveModel =
        effectiveContextWindow === model.contextWindow
          ? model
          : ({
              ...model,
              contextWindow: effectiveContextWindow,
            } as ModelEntity);
      const state = this.aiStreamMapper.createState();
      if (params.transcriptRetention) state.streamParts = new JournalRetainedParts(params.transcriptRetention);
      state.generationMetrics = new GenerationMetrics();
      // A caller that owns the durable journal also owns the causal identity.
      // UUID fallback keeps standalone adapter consumers backwards compatible.
      const modelCallId = index === 0 && params.modelCallId ? params.modelCallId : randomUUID();
      try {
        const settings = this.toCallSettings(agent, userSettings, params.abortSignal);
        if (child?.maxOutputTokens) settings.maxOutputTokens = child.maxOutputTokens;
        const tools = index === 0 ? preBuiltTools : await buildTools(resolvedCapabilities);
        const providerOptions = this.buildProviderOptions(model, agent);
        const toolOverhead = Object.keys(tools).length * 500;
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
        const rawLogicalMessages = this.toModelMessages(parsedPrompt, historyWindow);
        const turnUserGoal = parsedPrompt
          .map((p) => (p.type === 'text' ? p.text : ''))
          .join('\n')
          .trim();
        const activeModelConfig = model.provider ? this.toAiModelConfig(model) : null;
        const staticOverheadTokens = this.estimateStaticContextTokens(systemPrompt, serializedInstructionBlocks, tools);
        const turnPruned =
          this.historyPruning && effectiveContextWindow && effectiveContextWindow > 0
            ? await this.historyPruning.pruneOutboundMessages({
                messages: rawLogicalMessages,
                contextWindow: effectiveContextWindow,
                staticOverheadTokens,
                currentGoal: turnUserGoal,
                stepNumber: 0,
                isMidTurn: false,
                projectId: params.projectId ?? null,
                agentId: agent.id,
                agentName: agent.name,
                agentModels: agent.capabilityModels ?? null,
                activeModel: activeModelConfig,
                conversationId: params.conversationId ?? null,
                taskId: params.taskId ?? null,
                runId: params.generationRunId ?? null,
                signal: params.abortSignal,
              })
            : null;
        const logicalMessages = turnPruned ? turnPruned.messages : rawLogicalMessages;

        const sdkSubagentTools = new Set<string>();
        const attachSubagentExecutors = (currentTools: ToolSet) => {
          for (const [name, tool] of Object.entries(currentTools)) {
            if (tool.execute && isStreamInterceptedToolName(name)) sdkSubagentTools.add(name);
          }
          if (child?.delegation === 'caller') return;
          for (const [name, tool] of Object.entries(currentTools)) {
            if (!isStreamInterceptedToolName(name) || tool.execute) continue;
            sdkSubagentTools.add(name);
            const adapter = this;
            // Preliminary results preserve child progress; the final result enters SDK history.
            tool.execute = async function* (args, options) {
              const stream = adapter.handleSubagentToolCall(
                name,
                args,
                agent,
                model,
                userSettings,
                options.abortSignal ?? params.abortSignal,
                executionContext,
                advisorBindings,
                params.memoryContext,
                params.sessionContext,
              );
              let next = await stream.next();
              while (!next.done) {
                yield { subagentEvent: next.value };
                next = await stream.next();
              }
              adapter.aiStreamMapper.captureSubagentResult(state, next.value);
              yield next.value.conversationMessage || next.value.results?.length ? next.value : next.value.text;
            };
          }
        };
        attachSubagentExecutors(tools);
        const effectiveToolChoice = params.streamControls?.toolChoice;
        const effectiveActiveTools = params.streamControls?.activeTools;

        const result = await this.buildStreamResult(settings, logicalMessages, model, tools, systemPrompt, instructionBlocks, providerOptions, {
          contextWindow: effectiveContextWindow,
          userPrompt: parsedPrompt
            .map((p) => (p.type === 'text' ? p.text : ''))
            .join('\n')
            .trim(),
          useCompaction: compressionEnabled,
          maxToolSteps: child?.maxToolSteps,
          stopAfterAcceptedSubmit: child?.stopAfterAcceptedSubmit,
          traceId: params.traceId,
          preflightPrompt: undefined,
          taskId: params.taskId,
          stepId: params.taskContext?.stepId ?? undefined,
          conversationId: params.conversationId,
          projectId: params.projectId,
          modelId: model.id,
          admissionTeamId: executionContext.admissionTeamId,
          providerKind: model.provider?.name ?? null,
          toolChoice: effectiveToolChoice,
          activeTools: effectiveActiveTools,
          hasCapturedSendTask: params.streamControls?.hasCapturedSendTask,
          initialToolChoiceOnly: false,
          onProviderRequest: async () => {
            await params.onProviderRequest?.();
            state.generationMetrics?.sent();
          },
          onStepRequestCaptured: params.onProviderRequestBody,
          onLoopGuardDiagnostics: (diagnostics) => {
            state.loopGuardDiagnostics = diagnostics;
          },
          pruneStepMessages:
            this.historyPruning && effectiveContextWindow && effectiveContextWindow > 0
              ? async ({ stepNumber, messages: stepMessages }) => {
                  const pruner = this.historyPruning;
                  if (!pruner) return undefined;
                  const outcome = await pruner.pruneOutboundMessages({
                    messages: stepMessages,
                    contextWindow: effectiveContextWindow,
                    staticOverheadTokens,
                    currentGoal: turnUserGoal,
                    stepNumber,
                    isMidTurn: true,
                    projectId: params.projectId ?? null,
                    agentId: agent.id,
                    agentName: agent.name,
                    agentModels: agent.capabilityModels ?? null,
                    activeModel: activeModelConfig,
                    conversationId: params.conversationId ?? null,
                    taskId: params.taskId ?? null,
                    runId: params.generationRunId ?? null,
                    signal: params.abortSignal,
                  });
                  return outcome.appliedOperations > 0 ? outcome.messages : undefined;
                }
              : undefined,
          workingDirectory: params.context?.currentPath,
          abortSignal: params.abortSignal,
          preferNonStreaming: params.preferNonStreaming,
        });
        this.logger.info(
          `[stream:start] agent="${agent.name}" model="${model.name}" transport=${params.preferNonStreaming ? 'non-streaming' : 'sse'} tools=[${Object.keys(tools).join(', ')}]`,
        );

        if (params.onContextReady) {
          try {
            const snapshotTools = Object.keys(tools).map((name) => {
              const t = tools[name] as ToolContextSnapshot;
              return {
                name,
                description: t.description || '',
                parameters: t.parameters || t.inputSchema || {},
              };
            });
            const snapshotProviderOptions = this.withoutProviderInstructions(providerOptions);
            await params.onContextReady({
              modelInput: {
                ...(systemPrompt.trim() ? { systemPrompt: systemPrompt.trim() } : {}),
                ...(instructionBlocks.length
                  ? {
                      instructionContexts: snapshotInstructionBlocks(instructionBlocks),
                    }
                  : {}),
                messages: logicalMessages,
                ...(snapshotTools.length ? { tools: snapshotTools } : {}),
              },
              requestMetadata: {
                ...(child
                  ? {
                      childExecution: {
                        depth: child.depth,
                        parentAgentId: child.parentAgentId,
                        childId: child.childId,
                        role: child.role,
                        policySource: child.policySource,
                        maxDepth: child.maxDepth,
                        maxToolSteps: child.maxToolSteps,
                      },
                    }
                  : {}),
                composition: {
                  requestedController: 'engine',
                  effectiveController: 'engine',
                  primaryEngines:
                    agent.resolvedExecutionSequence?.map(({ type, id }) => ({
                      kind: type,
                      id,
                    })) ?? [],
                },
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
                  systemMessageMode: resolveSystemMessageMode(model.provider?.name),
                  ...(Object.keys(snapshotProviderOptions).length ? { providerOptions: snapshotProviderOptions } : {}),
                  toolChoice: effectiveToolChoice ?? 'auto',
                  ...((effectiveActiveTools ?? Object.keys(tools)).length
                    ? {
                        activeTools: effectiveActiveTools ?? Object.keys(tools),
                      }
                    : {}),
                },
                ...(customToolResolutions.size
                  ? {
                      customToolResolutions: [...customToolResolutions.values()],
                    }
                  : {}),
                effectivePermissions: {
                  toolUseMode: agent.toolUseMode,
                  skillUseMode: agent.skillUseMode,
                  mcpUseMode: agent.mcpUseMode,
                  toolPermissionCount: resolvedCapabilities.toolPermissions.length,
                },
                ...(resolvedCapabilities.skills.length
                  ? {
                      skills: this.getAttachedSkills(resolvedCapabilities.skills),
                    }
                  : {}),
                modelCallId,
              },
            });
          } catch (err) {
            this.logger.error(`Failed to invoke onContextReady: ${err}`);
          }
        }

        const modelAttempt = {
          attempt: index + 1,
          modelId: model.id,
          modelName: model.name,
          modelCallId,
        };
        yield* this.processStream(
          agent,
          model,
          params.userSettings,
          result,
          state,
          params.abortSignal,
          async (part) => {
            await params.onStreamPart?.(part, `${modelCallId}:${traceSourceReference(part, streamPartIndex++)}`, modelAttempt);
          },
          executionContext,
          advisorBindings,
          params.memoryContext,
          params.sessionContext,
          sdkSubagentTools,
          child?.delegation === 'caller',
          authoredArguments,
        );
        yield* this.tryFallbackText(result, state, params.abortSignal);
        this.assertMeaningfulGeneration(params, agent, state);

        this.logger.debug(`completed model="${model.name}" fallbackAttempt=${index > 0}`);
        return this.aiStreamMapper.toGenerationResult(state);
      } catch (error) {
        yield* this.drainAuthoredArguments(
          authoredArguments,
          state,
          async (part) => {
            await params.onStreamPart?.(part, `${modelCallId}:${traceSourceReference(part, streamPartIndex++)}`, {
              attempt: index + 1,
              modelId: model.id,
              modelName: model.name,
              modelCallId,
            });
          },
          true,
        );
        lastError = error instanceof AiModelFallbackError ? error.originalError : error;
        if (this.canTryNextModel(error, index, models.length, params.abortSignal)) {
          this.logger.warn(
            `[stream:model-fallback] agent="${agent.name}" failedModel="${model.name}" nextModel="${models[index + 1].name}" reason="${AiAdapter.rateLimitErrorMessage(
              lastError,
            )}"`,
          );
          const fallback = {
            type: 'provider-fallback' as const,
            from: model.name,
            to: models[index + 1].name,
            providerType: 'model' as const,
          };
          await params.onStreamPart?.(fallback, `${modelCallId}:${traceSourceReference(fallback, streamPartIndex++)}`, {
            attempt: index + 1,
            modelId: model.id,
            modelName: model.name,
            modelCallId,
          });
          yield fallback;
          continue;
        }
        throw lastError instanceof Error
          ? lastError
          : new Error(AiAdapter.rateLimitErrorMessage(lastError), {
              cause: lastError,
            });
      }
    }

    throw lastError instanceof Error ? lastError : new Error(AiAdapter.rateLimitErrorMessage(lastError));
  }

  private async *processStream(
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    result: Awaited<ReturnType<AiStreamMapper['buildStreamResult']>>,
    state: AiStreamState,
    abortSignal?: AbortSignal,
    onStreamPart?: (part: MessageStreamChunk) => Promise<void>,
    executionContext?: SubagentExecutionContext,
    advisorBindings?: Record<
      string,
      {
        advisorAgentId: string;
        advisorName: string;
        advisorPolicy?: AdvisorPolicy | null;
      }
    >,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    sdkSubagentTools = new Set<string>(),
    callerOwnsDelegation = false,
    authoredArguments = new Map<string, { toolName: string; input: Record<string, unknown> }>(),
  ): AsyncGenerator<MessageStreamChunk> {
    const a2uiExtractor = this.a2uiResponseStream.createExtractor();
    const discoveryCalls = new Map<string, { toolName: string; input: unknown }>();
    const codeModeParentIds = new Set<string>();
    for await (const chunk of result.fullStream) {
      if (chunk.type === 'tool-call' && (chunk.toolName === 'execute_tools' || chunk.toolName === 'execute_tool'))
        discoveryCalls.set(chunk.toolCallId, { toolName: chunk.toolName, input: chunk.input });
      if (chunk.type === 'tool-call' && isCodeModeToolCall(chunk.toolName, chunk.input)) codeModeParentIds.add(chunk.toolCallId);
      yield* this.drainAuthoredArguments(authoredArguments, state, onStreamPart);
      if (isContextCompactionActivityEvent(chunk)) {
        const activity = chunk as MessageStreamChunk;
        state.streamParts.push({
          ...activity,
          occurredAt: new Date().toISOString(),
        });
        await onStreamPart?.(activity);
        yield activity;
        continue;
      }
      // Progress of a spawn streamed through execute_tool or an intercepted tool.
      // The terminal result remains the ordinary tool result.
      if (chunk.type === 'tool-result') {
        const event = readSubagentEvent(chunk.output);
        if (event) {
          const safeEvent = pruneStreamChunk({ ...event, occurredAt: new Date().toISOString() });
          state.streamParts.push(safeEvent);
          await onStreamPart?.(safeEvent);
          yield safeEvent;
          continue;
        }
        const codeModeEvent = readCodeModeEvent(chunk.output);
        if (codeModeEvent) {
          const nested = pruneStreamChunk({ ...withCodeModeParent(codeModeEvent, chunk.toolCallId), occurredAt: new Date().toISOString() });
          state.streamParts.push(nested);
          await onStreamPart?.(nested);
          yield nested;
          continue;
        }
        // The SDK repeats the last yielded value as the final result. It was
        // already surfaced (or is the terminal output), so do not store it twice.
        if (shouldSkipPreliminaryToolResult(chunk, codeModeParentIds)) continue;
        // A persisted-subagent delivery keeps its conversation provenance in the
        // execute_tool result; fold it into the turn like the direct call did.
        if (!('preliminary' in chunk && chunk.preliminary)) {
          const control = readSubagentControl(discoveryCalls.get(chunk.toolCallId), chunk.output);
          if (control?.control === 'message_subagent' && chunk.output && typeof chunk.output === 'object') {
            this.aiStreamMapper.captureSubagentResult(state, chunk.output as SubagentGenerationResult);
          }
        }
        if (this.isSdkSubagentResult(chunk, sdkSubagentTools)) continue;
      }
      this.logChunk(chunk);
      if (chunk.type === 'error' && !this.isAbortError(chunk.error, abortSignal)) {
        await onStreamPart?.(this.aiStreamMapper.normalizeChunk(chunk));
        throw new AiModelFallbackError(chunk.error);
      }
      if (chunk.type === 'text-delta') {
        state.generationMetrics?.capture(chunk);
        state.accumulatedText += chunk.text;
        for (const part of this.a2uiResponseStream.pushTextDelta(a2uiExtractor, chunk.text)) {
          const normalized =
            part.type === 'text-delta'
              ? part
              : ({
                  ...part,
                  occurredAt: new Date().toISOString(),
                } as MessageStreamChunk);
          state.streamParts.push(normalized as (typeof state.streamParts)[number]);
          await onStreamPart?.(normalized);
          yield normalized;
        }
      } else {
        this.aiStreamMapper.captureChunk(chunk, state);
      }

      if (!callerOwnsDelegation && this.shouldInterceptSubagentCall(chunk, model, sdkSubagentTools)) {
        const call = pruneStreamChunk({ ...this.aiStreamMapper.normalizeChunk(chunk), occurredAt: new Date().toISOString() });
        await onStreamPart?.(call);
        yield call;
        const subagentResult = yield* this.handleSubagentToolCall(
          chunk.toolName,
          chunk.input,
          agent,
          model,
          userSettings,
          abortSignal,
          executionContext,
          advisorBindings,
          memoryContext,
          sessionContext,
        );
        this.aiStreamMapper.captureSubagentResult(state, subagentResult);
        if (subagentResult.conversationMessage || subagentResult.results?.length) {
          const sentResult = pruneStreamChunk({
            type: 'tool-result' as const,
            toolCallId: chunk.toolCallId,
            toolName: chunk.toolName,
            output: subagentResult,
            occurredAt: new Date().toISOString(),
          });
          state.streamParts.push(sentResult);
          await onStreamPart?.(sentResult);
          yield sentResult;
        }
        continue;
      }

      if (chunk.type === 'text-delta') continue;

      const mapped = this.aiStreamMapper.normalizeChunk(chunk);
      const normalized = pruneStreamChunk(
        ['tool-call', 'tool-result', 'tool-error'].includes(mapped.type) ? { ...mapped, occurredAt: new Date().toISOString() } : mapped,
      );
      await onStreamPart?.(normalized);
      yield normalized;
    }
    for (const part of this.a2uiResponseStream.flush(a2uiExtractor)) {
      const normalized =
        part.type === 'text-delta'
          ? part
          : ({
              ...part,
              occurredAt: new Date().toISOString(),
            } as MessageStreamChunk);
      state.streamParts.push(normalized as (typeof state.streamParts)[number]);
      await onStreamPart?.(normalized);
      yield normalized;
    }
  }

  private async *drainAuthoredArguments(
    authored: Map<string, { toolName: string; input: Record<string, unknown> }>,
    state: AiStreamState,
    onStreamPart?: (part: MessageStreamChunk) => Promise<void> | void,
    force = false,
  ): AsyncGenerator<MessageStreamChunk> {
    for (const [toolCallId, value] of authored) {
      const original = state.streamParts.find((part) => part.type === 'tool-call' && part.toolCallId === toolCallId);
      if (!original && !force) continue;
      if (original) original.input = value.input;
      const correction = pruneStreamChunk<MessageStreamChunk>({
        type: 'tool-call',
        toolCallId,
        toolName: value.toolName,
        input: value.input,
        inputReplaced: true,
      });
      state.streamParts.push(correction);
      authored.delete(toolCallId);
      await onStreamPart?.(correction);
      yield correction;
    }
  }

  private isSdkSubagentResult(chunk: TextStreamPart<ToolSet>, sdkTools: Set<string>): chunk is Extract<TextStreamPart<ToolSet>, { type: 'tool-result' }> {
    return chunk.type === 'tool-result' && Boolean(chunk.preliminary) && sdkTools.has(chunk.toolName);
  }

  private shouldInterceptSubagentCall(
    chunk: TextStreamPart<ToolSet>,
    model: ModelEntity,
    sdkTools: Set<string>,
  ): chunk is Extract<TextStreamPart<ToolSet>, { type: 'tool-call' }> {
    return (
      chunk.type === 'tool-call' &&
      !chunk.invalid &&
      model.provider?.name !== 'github-copilot-account' &&
      isStreamInterceptedToolName(chunk.toolName) &&
      !sdkTools.has(chunk.toolName)
    );
  }

  /** Builds the tool-name -> advisor binding from the agent's granted advisor permissions. */
  private buildAdvisorBindings(permissions: ResolvedAgentCapabilities['toolPermissions']): Record<
    string,
    {
      advisorAgentId: string;
      advisorName: string;
      advisorPolicy?: AdvisorPolicy | null;
    }
  > {
    const advisors = permissions
      .filter((permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId)
      .map((permission) => ({
        id: permission.advisorAgentId as string,
        name: permission.advisorAgent?.name ?? 'advisor',
        advisorPolicy: permission.advisorPolicy,
      }));
    if (advisors.length === 0) return {};
    const names = advisorToolNamesFor(advisors);
    const bindings: Record<
      string,
      {
        advisorAgentId: string;
        advisorName: string;
        advisorPolicy?: AdvisorPolicy | null;
      }
    > = {};
    for (const advisor of advisors) {
      const toolName = names.get(advisor.id);
      if (toolName)
        bindings[toolName] = {
          advisorAgentId: advisor.id,
          advisorName: advisor.name,
          advisorPolicy: advisor.advisorPolicy,
        };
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
    advisorBindings?: Record<
      string,
      {
        advisorAgentId: string;
        advisorName: string;
        advisorPolicy?: AdvisorPolicy | null;
      }
    >,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
  ): AsyncGenerator<MessageStreamChunk, SubagentGenerationResult, unknown> {
    const subagentMessageDispatcher =
      this.moduleRef?.get(SubagentMessageDispatcherContract, {
        strict: false,
      }) ?? undefined;
    return yield* new AgentToolInvocationAdapter(this.advisorExecutor, this.subagentExecutor, subagentMessageDispatcher).invoke({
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
    });
  }

  private async buildStreamResult(
    settings: CallSettings,
    message: ModelMessage[],
    model: ModelEntity,
    tools: ToolSet,
    systemPrompt: string,
    instructionBlocks: InstructionBlock[],
    providerOptions: Record<string, unknown>,
    options?: {
      contextWindow?: number | null;
      userPrompt?: string;
      useCompaction?: boolean;
      preflightPrompt?: string;
      toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
      activeTools?: string[];
      hasCapturedSendTask?: () => boolean;
      initialToolChoiceOnly?: boolean;
      onProviderRequest?: () => Promise<void> | void;
      onStepRequestCaptured?: (payload: { stepIndex: number; requestBody: unknown; capturedAt: string }) => Promise<void> | void;
      onLoopGuardDiagnostics?: (diagnostics: ToolLoopGuardDiagnostics) => void;
      pruneStepMessages?: (input: { stepNumber: number; messages: ModelMessage[] }) => Promise<ModelMessage[] | undefined>;
      taskId?: string;
      stepId?: string | null;
      conversationId?: string;
      projectId?: string;
      modelId?: string;
      providerKind?: string | null;
      workingDirectory?: string;
      abortSignal?: AbortSignal;
      maxToolSteps?: number;
      stopAfterAcceptedSubmit?: boolean;
      preferNonStreaming?: boolean;
      traceId?: string;
      admissionTeamId?: string;
    },
  ) {
    if (model.provider?.name === 'github-copilot-account') {
      return {
        fullStream: this.githubCopilotStream.stream({
          model: model.name,
          messages: message,
          systemPrompt,
          instructionBlocks,
          tools,
          workingDirectory: options?.workingDirectory,
          abortSignal: options?.abortSignal,
          onProviderRequest: options?.onProviderRequest,
          admissionTeamId: options?.admissionTeamId,
        }),
        text: Promise.resolve(''),
      } as Awaited<ReturnType<AiStreamMapper['buildStreamResult']>>;
    }
    const modelInstance = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    const buildInput = {
      settings,
      model: admittedLanguageModel(modelInstance as object, {
        team: options?.admissionTeamId ?? options?.conversationId ?? model.id,
        provider: model.provider?.id ?? model.provider?.name ?? model.id,
        signal: options?.abortSignal,
        beforeDispatch: options?.onProviderRequest,
        journal: admissionJournalFor(this.admissionDataSource),
      }) as typeof modelInstance,
      providerOptions,
      systemPrompt,
      instructionBlocks,
      systemMessageMode: resolveSystemMessageMode(model.provider?.name),
      sendSystemPrompt: !this.usesOAuthAccountProvider(model),
      messages: message,
      tools,
      contextWindow: options?.contextWindow,
      toolChoice: options?.toolChoice,
      activeTools: options?.activeTools,
      hasCapturedSendTask: options?.hasCapturedSendTask,
      initialToolChoiceOnly: options?.initialToolChoiceOnly,
      maxToolSteps: options?.maxToolSteps,
      stopAfterAcceptedSubmit: options?.stopAfterAcceptedSubmit,
      preferNonStreaming: options?.preferNonStreaming,
      // Actual provider dispatch owns this hook after its admission grant.
      onProviderRequest: undefined,
      onStepRequestCaptured: options?.onStepRequestCaptured,
      onLoopGuardDiagnostics: options?.onLoopGuardDiagnostics,
      pruneStepMessages: options?.pruneStepMessages,
      recoverFromContextBudget: async () => {
        // Trim oldest non-system history turns while keeping the latest user message intact
        // so tool-heavy histories recover gracefully instead of crashing preflight.
        const trimmed = [...message];
        while (trimmed.length > 2) {
          const dropIdx = trimmed.findIndex((entry, idx) => idx < trimmed.length - 1 && entry.role !== 'system');
          if (dropIdx < 0) break;
          trimmed.splice(dropIdx, 1);
          if (trimmed.length <= Math.max(2, Math.floor(message.length / 2))) break;
        }
        return { messages: trimmed };
      },
    };

    if (options?.useCompaction && options.contextWindow && options.contextWindow > 0 && options.userPrompt) {
      const compactionService = this.resolveMidGenerationCompactionService(options.taskId);
      return {
        fullStream: this.aiStreamMapper.streamWithCompaction({
          buildInput,
          compactionService,
          projectId: options.projectId,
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

  private resolveMidGenerationCompactionService(taskId?: string): Pick<MidGenerationCompactionService, 'compact'> {
    if (taskId && this.midGenerationCompaction && typeof this.midGenerationCompaction.compact === 'function') {
      return this.midGenerationCompaction;
    }
    return createInlineMidGenerationCompactor(this.logger);
  }

  private resolveToolRegistry(): ToolRegistryContract | undefined {
    const registry = this.toolRegistry;
    return typeof registry?.get === 'function' && typeof registry?.values === 'function' ? registry : undefined;
  }

  private async resolveCurationAllowedTools(taskId?: string): Promise<ReadonlySet<string> | null> {
    if (!taskId) return null;
    const policy = this.curationTaskToolPolicy;
    return typeof policy?.allowedTools === 'function' ? ((await policy.allowedTools(taskId)) ?? null) : null;
  }

  private estimateStaticContextTokens(systemPrompt: string, serializedInstructionBlocks: readonly string[], tools: ToolSet): number {
    let totalChars = systemPrompt.length;
    for (const block of serializedInstructionBlocks) totalChars += block.length;
    for (const [name, rawTool] of Object.entries(tools)) {
      const snapshot = rawTool as ToolContextSnapshot;
      totalChars += name.length + (snapshot.description?.length ?? 0);
      totalChars += this.stringifyForHistoryBudget(snapshot.inputSchema ?? snapshot.parameters ?? {}).length;
    }
    return Math.ceil(totalChars / 3.2);
  }

  private buildPromptContext(
    agent: AgentEntity,
    resolvedCapabilities: ResolvedAgentCapabilities,
    agencyContext?: string,
    memoryContext?: MemoryContextBundle,
    conversationContext?: string,
    sessionContext?: string,
    taskText?: string,
    suppliedSkillIds: readonly string[] = [],
    includeA2ui = false,
  ): { systemPrompt: string; instructionBlocks: InstructionBlock[] } {
    const operational = buildOperationalInstructionContent(agent, agencyContext);
    const formattedConversation = this.formatConversationContext(conversationContext);
    const instructionBlocks: InstructionBlock[] = [
      // Static skill and A2UI instructions stay before dynamic operational (<line_context>), memory, session, and conversation blocks to preserve KV-cache prefix stability across retries.
      ...buildDirectSkillInstructionBlocks(resolvedCapabilities.skills, {
        includeSkillMarkdown: agent.injectSkillMarkdown ?? true,
        taskText: taskText ?? '',
        suppliedSkillIds,
      }),
      ...(includeA2ui ? [{ source: 'operational' as const, content: a2uiGenerativeInstructionBlock() }] : []),
      ...(operational ? [{ source: 'operational' as const, content: operational }] : []),
      ...memoryInstructionBlocks(memoryContext),
      ...buildOptionalPromptTailBlocks(sessionContext, formattedConversation),
    ];

    return {
      systemPrompt: agent.systemPrompt || '',
      instructionBlocks,
    };
  }

  private buildProviderOptions(model: ModelEntity, agent?: AgentEntity): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    const providerName = model.provider?.name?.toLowerCase();
    const existing: Record<string, unknown> = {};

    if (providerName === 'openrouter' && this.isReasoningModel(model.name)) {
      // biome-ignore lint/style/useNamingConvention: OpenRouter provider option uses its documented wire key
      existing.openrouter = { reasoning: { max_tokens: 256 } };
    }

    this.applyGoogleThinkingOptions(existing, providerName, model.name, agent?.reasoningEffort);

    if (agent?.reasoningEffort != null) {
      const effortLevel = this.resolveOpenAiCompatibleReasoningEffort(agent.reasoningEffort);
      existing.openai = {
        ...((existing.openai as Record<string, unknown>) ?? {}),
        reasoningEffort: effortLevel,
      };
      existing.anthropic = {
        ...((existing.anthropic as Record<string, unknown>) ?? {}),
        reasoningEffort: agent.reasoningEffort,
      };
      existing.openaiCompatible = {
        ...((existing.openaiCompatible as Record<string, unknown>) ?? {}),
        reasoningEffort: effortLevel,
      };
      if (providerName && !['openai', 'anthropic', 'google', 'openrouter'].includes(providerName)) {
        existing[providerName] = {
          ...((existing[providerName] as Record<string, unknown>) ?? {}),
          reasoningEffort: effortLevel,
        };
      }
    }

    if (Object.keys(existing).length > 0) options.providerOptions = existing;

    return options;
  }

  private resolveOpenAiCompatibleReasoningEffort(effort: number): 'off' | 'low' | 'medium' | 'high' | 'xhigh' {
    if (!Number.isFinite(effort) || effort <= 0) return 'off';
    if (effort <= 0.35) return 'low';
    if (effort <= 0.65) return 'medium';
    if (effort < 0.9) return 'high';
    return 'xhigh';
  }

  private resolveGoogleThinkingLevel(modelName: string, effort: number): 'minimal' | 'low' | 'medium' | 'high' {
    const isProModel = /\bpro\b|-pro\b/i.test(modelName);
    if (effort <= 0.1 && !isProModel) return 'minimal';
    if (effort <= 0.35) return 'low';
    if (effort <= 0.7) return 'medium';
    return 'high';
  }

  private resolveGoogleThinkingCalibration(modelName: string | undefined, reasoningEffort: number | null | undefined): Record<string, unknown> {
    if (typeof reasoningEffort !== 'number' || !Number.isFinite(reasoningEffort)) return {};
    const name = modelName?.trim() ?? '';
    const clamped = Math.max(0, Math.min(1, reasoningEffort));
    if (/gemini-(?:[3-9]|\d{2,})(?:\.\d+)?/i.test(name)) {
      return { thinkingLevel: this.resolveGoogleThinkingLevel(name, clamped) };
    }
    if (/gemini-2\.5/i.test(name)) {
      const isProModel = /\bpro\b|-pro\b/i.test(name);
      if (clamped <= 0 && !isProModel) return { thinkingBudget: 0 };
      const budget = Math.min(24_576, Math.max(1_024, Math.round(clamped * 24_576)));
      return { thinkingBudget: budget };
    }
    return {};
  }

  private applyGoogleThinkingOptions(
    existing: Record<string, unknown>,
    providerName: string | undefined,
    modelName?: string,
    reasoningEffort?: number | null,
  ): void {
    if (providerName !== 'google' && providerName !== 'google-vertex') return;
    const google = (existing.google as Record<string, unknown>) ?? {};
    const thinkingConfig = (google.thinkingConfig as Record<string, unknown>) ?? {};
    const calibration = this.resolveGoogleThinkingCalibration(modelName, reasoningEffort);
    existing.google = {
      ...google,
      thinkingConfig: {
        ...thinkingConfig,
        ...calibration,
        includeThoughts: true,
      },
    };
  }

  private usesOAuthAccountProvider(model: ModelEntity): boolean {
    return model.provider?.name?.toLowerCase().endsWith('-account') ?? false;
  }

  private withoutProviderInstructions(providerOptions: Record<string, unknown>): Record<string, unknown> {
    const snapshot = structuredClone(providerOptions);
    const providers = snapshot.providerOptions;
    if (!providers || typeof providers !== 'object' || Array.isArray(providers)) return snapshot;
    const openai = (providers as Record<string, unknown>).openai;
    if (!openai || typeof openai !== 'object' || Array.isArray(openai)) return snapshot;
    delete (openai as Record<string, unknown>).instructions;
    if (Object.keys(openai).length === 0) delete (providers as Record<string, unknown>).openai;
    if (Object.keys(providers).length === 0) delete snapshot.providerOptions;
    return snapshot;
  }

  private getSkillRefs(skills: SkillWithFiles[]): string[] {
    return skills.flatMap((skill) => [skill.id, skill.name]).filter(Boolean);
  }

  private getAttachedSkills(skills: SkillWithFiles[]): AttachedSkillMetadata[] {
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      files: ((skill.files ?? []) as Array<{ path: string }>).map((file) => ({
        path: file.path,
      })),
    }));
  }

  private buildSubagentDiscovery(
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): SubagentDiscoveryContext {
    const spawnStream = (toolName: string, args: Record<string, unknown>) => {
      if (toolName === 'spawn_subagent')
        return this.subagentExecutor.executeSubagentStream({
          parentAgent: agent,
          model,
          prompt: String(args.prompt ?? ''),
          name: typeof args.name === 'string' ? args.name : undefined,
          systemPrompt: String(args.systemPrompt ?? ''),
          depth: (executionContext?.currentDepth ?? 0) + 1,
          userSettings,
          memoryContext,
          sessionContext,
          abortSignal,
          executionContext,
        });
      if (toolName === 'spawn_subagent_team')
        return this.subagentExecutor.executeTeamStream({
          parentAgent: agent,
          model,
          objective: String(args.objective ?? ''),
          suggestedTasks: Array.isArray(args.suggestedTasks) ? args.suggestedTasks.map(String) : [],
          leaderSystemPrompt: String(args.leaderSystemPrompt ?? ''),
          leaderName: typeof args.leaderName === 'string' ? args.leaderName : undefined,
          depth: (executionContext?.currentDepth ?? 0) + 1,
          userSettings,
          memoryContext,
          sessionContext,
          abortSignal,
          executionContext,
        });
      throw new Error('SUBAGENT_DISCOVERY_TOOL_UNSUPPORTED');
    };
    return {
      depth: (executionContext?.currentDepth ?? 0) + 1,
      streamSubagent: spawnStream,
      executeSubagent: async (toolName, args) => {
        if (isSubagentMessageToolName(toolName)) {
          const dispatcher =
            this.moduleRef?.get(SubagentMessageDispatcherContract, {
              strict: false,
            }) ?? undefined;
          const callerConversationId = executionContext?.conversationId ?? undefined;
          if (!dispatcher)
            return {
              text: 'Error: messaging persisted subagents is not available in this runtime.',
            };
          if (!callerConversationId)
            return {
              text: 'Error: message_subagent can only be used inside a conversation that owns subagents.',
            };
          const subagentId = String(args.subagentId ?? '').trim();
          if (toolName === 'inspect_subagent_delivery') {
            if (!subagentId || !args.receiptId) return { text: 'Error: inspection requires subagentId and receiptId.' };
            return dispatcher.inspectDelivery({
              callerConversationId: callerConversationId as UUID,
              subagentId: subagentId as UUID,
              receiptId: String(args.receiptId),
              accountUserId: executionContext?.userProfileId as UUID | undefined,
            });
          }
          const message = String(args.message ?? '').trim();
          if (!subagentId) return { text: 'Error: message_subagent requires a "subagentId".' };
          if (!message)
            return {
              text: 'Error: message_subagent requires a non-empty "message".',
            };
          try {
            return await dispatcher.dispatch({
              callerConversationId: callerConversationId as UUID,
              subagentId: subagentId as UUID,
              message,
              operationId:
                typeof args.operationId === 'string'
                  ? args.operationId
                  : executionContext?.generationRunId
                    ? `${executionContext.generationRunId}:message:${subagentId}:${createHash('sha256').update(message).digest('hex')}`
                    : undefined,
              retryFailed: args.retryFailed === true,
              executionContext: executionContext
                ? { ...executionContext, currentDepth: (executionContext.currentDepth ?? 0) + 1, parentAgentId: agent.id }
                : undefined,
              abortSignal,
              accountUserId: executionContext?.userProfileId as UUID | undefined,
            });
          } catch (error) {
            return {
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            };
          }
        }
        if (toolName === 'ask_advisor') {
          const advisorStream = this.advisorExecutor.consultAdvisorStream({
            callerAgent: agent,
            advisorRef: {
              id: args.advisorId ? String(args.advisorId) : undefined,
              name: args.advisorName ? String(args.advisorName) : undefined,
            },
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
        if (toolName === 'ask_parent') {
          // Child-side of the persisted subagent↔parent dialogue: a child conversation turn asks
          // its parent. Routed to the parent (idle or active) via the dispatcher + coordinator,
          // keyed by parentConversationId. No parent / no runtime → degrade gracefully.
          const dispatcher =
            this.moduleRef?.get(SubagentMessageDispatcherContract, {
              strict: false,
            }) ?? undefined;
          const childConversationId = executionContext?.conversationId ?? undefined;
          const question = String(args.question ?? '').trim();
          if (!dispatcher || !childConversationId || !question) {
            return { text: 'Proceed using your best judgement.' };
          }
          try {
            const parentReply = await dispatcher.askParentFromChild({
              childConversationId: childConversationId as UUID,
              question,
              context: args.context !== undefined ? String(args.context) : undefined,
              depth: (executionContext?.currentDepth ?? 0) + 1,
              abortSignal,
            });
            return { text: parentReply?.answer ?? 'Proceed using your best judgement.' };
          } catch (error) {
            return {
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            };
          }
        }
        return drainSubagentStream(spawnStream(toolName, args));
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

  private toCallSettings(agent: AgentEntity | undefined, userSettings: UserSettingsEntity, abortSignal?: AbortSignal): CallSettings {
    // Local inference speed is hardware/model dependent and can legitimately
    // spend minutes producing reasoning before visible text. A fixed wall-clock
    // timeout aborts healthy LM Studio streams; the caller's cancellation signal
    // remains attached so Stop and task cancellation still work.
    // Stream liveness is enforced by the orchestration layer as a resettable
    // idle timeout. A wall-clock timeout here would abort healthy long streams.
    return {
      temperature: this.optionalNumber(agent?.temperature ?? userSettings.defaultTemperature),
      topP: this.optionalNumber(agent?.topP ?? userSettings.defaultTopP),
      presencePenalty: this.optionalNumber(agent?.presencePenalty ?? userSettings.defaultPresencePenalty),
      frequencyPenalty: this.optionalNumber(agent?.frequencyPenalty ?? userSettings.defaultFrequencyPenalty),
      abortSignal: this.buildAbortSignal(undefined, abortSignal),
    };
  }

  private optionalNumber(value: number | null | undefined): number | undefined {
    return value == null ? undefined : value;
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      id: model.id,
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
        ...(model.credentialId ? { credentialId: model.credentialId } : {}),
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
    for (const message of history)
      if (journalTranscriptReferenceFromParts(message.streamParts)) throw new Error('JOURNAL_TRANSCRIPT_UNRESOLVED_PROVIDER_HISTORY');

    const { priorHistory, handoffHistory } = splitTrailingHandoffHistory(history);
    const priorHistoryMessages = priorHistory.flatMap((msg) => this.toHistoryEntryMessages(msg));
    const currentMessage = this.toCurrentUserMessage(currentPrompt);
    const handoffReplayMessages = sanitizeHandoffReplayMessages(handoffHistory.flatMap((msg) => this.toAssistantHistoryMessages(msg)));
    const continuationSuffix: ModelMessage[] = handoffReplayMessages.length > 0 ? [{ role: 'user', content: HANDOFF_CONTINUATION_USER_PROMPT }] : [];

    return mergeAdjacentAssistantMessages([...priorHistoryMessages, currentMessage, ...handoffReplayMessages, ...continuationSuffix]);
  }

  private toHistoryEntryMessages(msg: MessageEntity): ModelMessage[] {
    if (msg.input && msg.output) {
      return [{ role: 'user', content: msg.input } as ModelMessage, ...this.toAssistantHistoryMessages(msg)];
    }

    if (msg.output) {
      return this.toAssistantHistoryMessages(msg);
    }

    const content = Array.isArray(msg.content) ? msg.content.map((part) => this.toHistoryContentPart(part)) : msg.content;
    return [
      {
        role: msg.role === 'tool' ? 'assistant' : msg.role,
        content: content as string | ModelMessage['content'],
        ...(msg.providerOptions ? { providerOptions: msg.providerOptions } : {}),
      } as ModelMessage,
    ];
  }

  private toHistoryContentPart(part: Record<string, unknown>): Record<string, unknown> {
    if (part.type === 'file') {
      return {
        type: 'text',
        text: this.formatFileAsText(part as ParsedFilePrompt, true),
      };
    }
    if (part.type === 'text' && typeof part.text === 'string') return { type: 'text', text: part.text };
    return part;
  }

  private toCurrentUserMessage(currentPrompt: ParsedUserPrompt[]): ModelMessage {
    const currentContent = currentPrompt.map((part) => this.toCurrentPromptPart(part));
    return {
      role: 'user',
      content: currentContent.length === 1 && currentContent[0]?.type === 'text' ? currentContent[0].text : currentContent,
    } as ModelMessage;
  }

  private toCurrentPromptPart(part: ParsedUserPrompt): Record<string, unknown> {
    if (part.type === 'text') return { type: 'text', text: part.text };
    if (part.delivery === 'native' && part.dataUrl) {
      if (part.mediaType.startsWith('image/')) {
        return {
          type: 'image',
          image: part.dataUrl,
          mediaType: part.mediaType,
        };
      }
      return {
        type: 'file',
        data: part.dataUrl,
        mediaType: part.mediaType,
        filename: part.name,
      };
    }
    return { type: 'text', text: this.formatFileAsText(part) };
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

    const resultByCallId = new Map<
      string,
      {
        toolName: string;
        output: { type: 'text' | 'error-text'; value: string };
      }
    >();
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
      messages.push({
        role: 'assistant',
        content: assistantParts.splice(0),
      } as ModelMessage);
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
      assistantParts.push({
        type: 'tool-call',
        toolCallId,
        toolName,
        input: part.input ?? {},
      });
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

  private async *tryFallbackText(
    result: Awaited<ReturnType<AiStreamMapper['buildStreamResult']>>,
    state: AiStreamState,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<MessageStreamChunk> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (!finalText) return;
      const chunk = this.aiStreamMapper.captureFallbackText(finalText, state);
      yield this.aiStreamMapper.normalizeChunk(chunk);
      this.logger.info(`[stream:fallback] used result.text, length=${finalText.length}`);
    } catch (err) {
      if (!this.isAbortError(err, abortSignal)) {
        throw new AiModelFallbackError(err);
      }
      this.logger.warn('AI fallback text retrieval failed', err);
    }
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
      const identity = `${model.id}:${model.credentialId ?? 'primary'}`;
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
  }

  private canTryNextModel(error: unknown, index: number, modelCount: number, abortSignal?: AbortSignal): boolean {
    if (index >= modelCount - 1) return false;
    const rootError = error instanceof AiModelFallbackError ? error.originalError : error;
    if (this.isAbortError(rootError, abortSignal) || findLocalResourceError(rootError)) return false;
    if (error instanceof AiModelFallbackError) return true;
    if (this.isRateLimitError(error)) return true;
    return true;
  }

  private isAbortError(error: unknown, abortSignal?: AbortSignal): boolean {
    if (abortSignal?.aborted) return true;
    if (!error || typeof error !== 'object') return false;
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    const record = error as { name?: unknown; code?: unknown; cause?: unknown };
    return record.name === 'AbortError' || record.code === 'ABORT_ERR' || (record.cause !== error && this.isAbortError(record.cause));
  }

  private hasMeaningfulStreamOutput(state: AiStreamState): boolean {
    if (state.accumulatedText.trim().length > 0) return true;
    return (
      (state.streamParts instanceof JournalRetainedParts && state.streamParts.hasSemanticOutput) ||
      state.streamParts.some((part) => ['text-delta', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error', 'a2ui-message'].includes(part.type))
    );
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
    throwIfAborted(params.abortSignal);

    const streamError = this.extractStreamErrorMessage(state);
    if (streamError) throw new Error(`Agent "${agent.name}" failed: ${streamError}`);

    if (params.childExecution?.delegation === 'caller' && hasCallerDelegationControlCall(state.streamParts)) {
      return;
    }

    if (state.accumulatedText.trim().length > 0) return;

    this.assertEmptyTextGeneration(params, agent, state);
  }

  private assertEmptyTextGeneration(params: GenerateStreamParams, agent: AgentEntity, state: AiStreamState): void {
    // An acknowledged route is the step's output; it no longer needs an
    // additional prose generation. Keep earlier tool failures in the trace,
    // while durable curation/provider coverage still determines batch status.
    if (params.taskId && hasSuccessfulSendTaskHandoff(state.streamParts)) return;

    const toolError = this.extractFailedToolMessage(state);
    if (toolError) throw new Error(toolError);

    // Tool-only turns are valid when the tool call itself is the result.
    if (this.hasMeaningfulStreamOutput(state)) return;

    if (params.taskId) {
      throw new Error(`Agent "${agent.name}" returned an empty response during task execution.`);
    }
    throw new Error(`Agent "${agent.name}" was interrupted or returned no response.`);
  }

  private extractFailedToolMessage(state: AiStreamState): string | null {
    if (state.streamParts instanceof JournalRetainedParts && state.streamParts.hasSuccessfulToolResult) {
      return null;
    }
    let terminalFailure: string | null = null;
    for (let index = state.streamParts.length - 1; index >= 0; index -= 1) {
      const part = state.streamParts[index];
      if (isSuccessfulToolResultPart(part)) return null;
      if (!terminalFailure) {
        terminalFailure = formatFailedToolPart(part);
      }
    }
    return terminalFailure;
  }

  private extractStreamErrorMessage(state: AiStreamState): string | null {
    for (const part of state.streamParts) {
      if (part.type !== 'error') continue;
      const error = (part as { error?: unknown }).error;
      return AiAdapter.rateLimitErrorMessage(error);
    }
    return null;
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

  private formatConversationContext(conversationContext?: string): string {
    const trimmed = conversationContext?.trim();
    if (!trimmed) return '';
    return trimmed;
  }
}

function buildOperationalInstructionContent(agent: AgentEntity, agencyContext?: string): string {
  const autoExposedMedia = resolveAutoExposedCapabilityTools(agent.capabilityModels);
  const mediaCapabilityHint =
    autoExposedMedia.activePacks.length > 0
      ? `Active agent capability toolsets (discoverable via search_tools): ${autoExposedMedia.activePacks.join(', ')}.`
      : '';
  return [
    agent.toolExecutionMode === ToolExecutionMode.ASYNC ? BACKGROUND_PROCESS_SECTION : '',
    'Use the supplied tool schemas to call authorized Lilka tools. Discovery tools reveal additional permitted tools, skills and MCP resources; discover them before use.',
    mediaCapabilityHint,
    agencyContext?.trim() || '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildOptionalPromptTailBlocks(sessionContext: string | undefined, formattedConversation: string): InstructionBlock[] {
  const blocks: InstructionBlock[] = [];
  const sessionBlock = projectInstructionsInstructionBlock(sessionContext ?? '');
  if (sessionBlock) blocks.push(sessionBlock);
  if (formattedConversation) {
    blocks.push({ source: 'conversation', content: formattedConversation });
  }
  return blocks;
}

const HANDOFF_CONTINUATION_USER_PROMPT = 'Continue from the interrupted attempt above and finish the request.';

const CALLER_DELEGATION_CONTROL_TOOLS = new Set(['submit_result', 'ask_parent', 'delegate_task', 'spawn_subagent', 'spawn_team']);

function throwIfAborted(abortSignal?: AbortSignal): void {
  if (!abortSignal?.aborted) return;
  const reason = abortSignal.reason;
  if (reason instanceof Error) throw reason;
  throw new Error(typeof reason === 'string' ? reason : 'Task execution timed out');
}

function hasCallerDelegationControlCall(parts: StoredStreamPart[]): boolean {
  return parts.some((part) => part.type === 'tool-call' && typeof part.toolName === 'string' && CALLER_DELEGATION_CONTROL_TOOLS.has(part.toolName));
}

function isFailedToolOutput(output: unknown): boolean {
  if (toolExecutionFailureCode(output) !== null) return true;
  return Boolean(output && typeof output === 'object' && (output as { success?: unknown }).success === false);
}

function isSuccessfulToolResultPart(part: StoredStreamPart): boolean {
  return part.type === 'tool-result' && !isFailedToolOutput((part as { output?: unknown }).output);
}

function formatFailedToolPart(part: StoredStreamPart): string | null {
  const toolName = String((part as { toolName?: unknown }).toolName ?? '');
  if (part.type === 'tool-error') {
    return `Tool "${toolName}" failed: ${AiAdapter.rateLimitErrorMessage((part as { error?: unknown }).error)}`;
  }
  if (part.type !== 'tool-result') return null;
  const output = (part as { output?: unknown }).output;
  if (!isFailedToolOutput(output)) return null;
  const error = (output as { error?: unknown }).error;
  if (!error) return null;
  return `Tool "${toolName}" failed: ${AiAdapter.rateLimitErrorMessage(error)}`;
}

function isSyntheticHandoffMessage(message: MessageEntity): boolean {
  return String(message.id ?? '').startsWith('handoff:');
}

function splitTrailingHandoffHistory(history: MessageEntity[]): {
  priorHistory: MessageEntity[];
  handoffHistory: MessageEntity[];
} {
  let splitIndex = history.length;
  while (splitIndex > 0 && isSyntheticHandoffMessage(history[splitIndex - 1])) {
    splitIndex -= 1;
  }
  return {
    priorHistory: history.slice(0, splitIndex),
    handoffHistory: history.slice(splitIndex),
  };
}

function isEmptyAssistantMessage(message: ModelMessage): boolean {
  if (message.role !== 'assistant') return false;
  if (typeof message.content === 'string') return message.content.trim().length === 0;
  if (!Array.isArray(message.content) || message.content.length === 0) return true;
  return message.content.every((part) => part.type === 'reasoning');
}

function stripReasoningPartsFromHandoff(message: ModelMessage): ModelMessage {
  if (message.role !== 'assistant' || !Array.isArray(message.content)) return message;
  const withoutReasoning = message.content.filter((part) => part.type !== 'reasoning');
  return { ...message, content: withoutReasoning } as ModelMessage;
}

function collectToolResultIdsAfter(messages: ModelMessage[], startIndex: number): Set<string> {
  const ids = new Set<string>();
  const next = messages[startIndex + 1];
  if (!next || next.role !== 'tool' || !Array.isArray(next.content)) return ids;
  for (const part of next.content) {
    if (part.type === 'tool-result' && typeof part.toolCallId === 'string') ids.add(part.toolCallId);
  }
  return ids;
}

function stripUnmatchedAssistantToolCalls(message: ModelMessage, availableResultIds: Set<string>): ModelMessage | null {
  if (message.role !== 'assistant' || !Array.isArray(message.content)) return message;
  const filtered = message.content.filter((part) => {
    if (part.type !== 'tool-call') return true;
    return typeof part.toolCallId === 'string' && availableResultIds.has(part.toolCallId);
  });
  if (filtered.length === 0) return null;
  return { ...message, content: filtered } as ModelMessage;
}

function collectToolCallIds(message: ModelMessage | undefined): Set<string> {
  const ids = new Set<string>();
  if (!message || message.role !== 'assistant' || !Array.isArray(message.content)) return ids;
  for (const part of message.content) {
    if (part.type === 'tool-call' && typeof part.toolCallId === 'string') ids.add(part.toolCallId);
  }
  return ids;
}

function filterToolResultsMatching(message: ModelMessage, expectedIds: Set<string>): ModelMessage | null {
  if (message.role !== 'tool' || !Array.isArray(message.content)) return message;
  const filtered = message.content.filter((part) => part.type === 'tool-result' && typeof part.toolCallId === 'string' && expectedIds.has(part.toolCallId));
  if (filtered.length === 0) return null;
  return { ...message, content: filtered } as ModelMessage;
}

function sanitizeHandoffReplayMessages(messages: ModelMessage[]): ModelMessage[] {
  const sanitized: ModelMessage[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const raw = messages[index];
    if (isEmptyAssistantMessage(raw)) continue;
    const message = stripReasoningPartsFromHandoff(raw);
    if (message.role === 'tool') {
      const cleanedTool = filterToolResultsMatching(message, collectToolCallIds(sanitized.at(-1)));
      if (cleanedTool) sanitized.push(cleanedTool);
      continue;
    }
    const cleaned = stripUnmatchedAssistantToolCalls(message, collectToolResultIdsAfter(messages, index));
    if (cleaned) sanitized.push(cleaned);
  }
  return sanitized;
}

function isContextCompactionActivityEvent(chunk: TextStreamPart<ToolSet> | ContextCompactionActivityEvent): chunk is ContextCompactionActivityEvent {
  return chunk.type === 'context-compaction-started' || chunk.type === 'context-compaction-completed' || chunk.type === 'context-compaction-failed';
}

type EffectiveDiscoveryCatalogInput = {
  stationHarness?: GenerateStreamParams['stationHarness'];
  resolvedCapabilities: ResolvedAgentCapabilities;
  preBuiltTools: ToolSet;
  customToolResolutions: ReadonlyMap<string, CustomToolResolution>;
  discoveredCatalogTools?: ReadonlyMap<string, string>;
  curationAllowed: ReadonlySet<string> | null;
  isCopilotProvider: boolean;
  subagentContext: {
    currentDepth: number;
    maxDepth: number;
    subagentRole?: SubagentRole;
    hasParentConversation: boolean;
  };
  toolRegistry?: ToolRegistryContract;
};

function sanitizeGroupSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed && !/\s/.test(trimmed) ? trimmed : null;
}

function resolveToolGroupSlug(group: unknown): string | null {
  if (typeof group === 'string') return sanitizeGroupSlug(group);
  const slug = group && typeof group === 'object' ? (group as { slug?: unknown }).slug : undefined;
  return sanitizeGroupSlug(slug);
}

function isCustomToolUnavailable(
  tool: NonNullable<ResolvedAgentCapabilities['toolPermissions'][number]['tool']>,
  customToolResolutions: ReadonlyMap<string, CustomToolResolution>,
): boolean {
  if (tool.kind !== 'custom') return false;
  if (tool.status && tool.status !== 'ready') return true;
  return Boolean(tool.ref && customToolResolutions.get(tool.ref)?.available === false);
}

function isToolPermissionEligible(
  tool: NonNullable<ResolvedAgentCapabilities['toolPermissions'][number]['tool']>,
  toolName: string,
  input: EffectiveDiscoveryCatalogInput,
): boolean {
  if (input.curationAllowed && (tool.kind === 'custom' || !input.curationAllowed.has(toolName))) return false;
  if (isCustomToolUnavailable(tool, input.customToolResolutions)) return false;
  if ((SKILL_ACCESS_TOOL_NAMES as readonly string[]).includes(toolName)) return false;
  if ((SUBAGENT_TOOL_NAMES as readonly string[]).includes(toolName)) {
    return !input.isCopilotProvider && isSubagentToolAvailable(toolName, input.subagentContext);
  }
  return true;
}

function resolveProxiedToolSlug(
  tool: NonNullable<ResolvedAgentCapabilities['toolPermissions'][number]['tool']>,
  toolName: string,
  directToolNames: ReadonlySet<string>,
  toolRegistry: ToolRegistryContract | undefined,
): string | null {
  if (directToolNames.has(toolName)) return null;
  const runtimeDef = toolRegistry?.get(toolName);
  if (runtimeDef?.directExpose === true) return null;
  if (runtimeDef && RuntimeCatalogPolicy.isRuntimeCatalogTool(runtimeDef)) return null;
  return resolveToolGroupSlug(runtimeDef?.group ?? tool.group);
}

function isMcpPermission(permission: ResolvedAgentCapabilities['toolPermissions'][number]): boolean {
  return permission.kind === ToolCallPermissionKind.MCP || (!permission.kind && Boolean(permission.mcp));
}

function extractPermissionToolTarget(
  permission: ResolvedAgentCapabilities['toolPermissions'][number],
): { tool: NonNullable<ResolvedAgentCapabilities['toolPermissions'][number]['tool']>; toolName: string } | null {
  if (permission.kind && permission.kind !== ToolCallPermissionKind.TOOL) return null;
  const tool = permission.tool;
  if (!tool?.name) return null;
  const toolName = tool.kind === 'custom' && tool.runtimeName ? tool.runtimeName : tool.name;
  return { tool, toolName };
}

function collectPermissionIntoDiscoveryCatalog(
  permission: ResolvedAgentCapabilities['toolPermissions'][number],
  input: EffectiveDiscoveryCatalogInput,
  directToolNames: ReadonlySet<string>,
  activeRegistry: ToolRegistryContract | undefined,
  permittedToolNames: Set<string>,
  discoverableGroups: Set<string>,
): void {
  if (isMcpPermission(permission)) {
    if (permission.mcp?.name && !input.curationAllowed) discoverableGroups.add('mcp');
    return;
  }
  const target = extractPermissionToolTarget(permission);
  if (!target || !isToolPermissionEligible(target.tool, target.toolName, input)) return;

  permittedToolNames.add(target.toolName);
  const slug = resolveProxiedToolSlug(target.tool, target.toolName, directToolNames, activeRegistry);
  if (slug) discoverableGroups.add(slug);
}

function resolveEffectiveDiscoveryCatalog(input: EffectiveDiscoveryCatalogInput): {
  discoverableToolGroups: string[];
  permittedToolNames: string[];
} {
  const directToolNames = new Set(Object.keys(input.preBuiltTools).filter((name) => !PROGRESSIVE_DISCOVERY_TOOL_NAMES.has(name)));
  const permittedToolNames = new Set<string>(directToolNames);
  const executionToolMode = resolveExecutionToolMode(input.preBuiltTools);
  if (executionToolMode !== 'progressive' && executionToolMode !== 'tool_names') {
    return { discoverableToolGroups: [], permittedToolNames: [...permittedToolNames] };
  }

  const discoverableGroups = new Set<string>();
  const activeRegistry = input.toolRegistry && input.toolRegistry.values().length > 0 ? input.toolRegistry : undefined;

  for (const permission of input.resolvedCapabilities.toolPermissions) {
    collectPermissionIntoDiscoveryCatalog(permission, input, directToolNames, activeRegistry, permittedToolNames, discoverableGroups);
  }

  for (const [toolName, group] of input.discoveredCatalogTools ?? []) {
    if (directToolNames.has(toolName) || PROGRESSIVE_DISCOVERY_TOOL_NAMES.has(toolName)) continue;
    permittedToolNames.add(toolName);
    const slug = resolveToolGroupSlug(group);
    if (slug) discoverableGroups.add(slug);
  }

  if (!input.curationAllowed && input.resolvedCapabilities.skills.length > 0) {
    for (const skillTool of SKILL_ACCESS_TOOL_NAMES) {
      if (!allowsStationTool(input.stationHarness, skillTool)) continue;
      permittedToolNames.add(skillTool);
      discoverableGroups.add('skills');
    }
  }

  return {
    discoverableToolGroups: [...discoverableGroups].sort((left, right) => left.localeCompare(right)),
    permittedToolNames: [...permittedToolNames].sort((left, right) => left.localeCompare(right)),
  };
}

const INLINE_RETAINED_CONTEXT_RATIO = 0.2;
const INLINE_SUMMARY_MAX_TOKENS_RATIO = 0.25;
const INLINE_SUMMARY_MAX_TOKENS_CAP = 2048;

function formatStepPreview(step: Record<string, unknown>): string {
  if (step.type === 'tool-call') {
    const inputStr = JSON.stringify(step.input ?? {}).slice(0, 2000);
    return `Tool call: ${String(step.toolName ?? 'unknown')}\nInput: ${inputStr}`;
  }
  if (step.type === 'tool-result') {
    const raw = typeof step.output === 'string' ? step.output : JSON.stringify(step.output ?? null);
    return `Tool result: ${String(step.toolName ?? 'unknown')}\nOutput: ${raw.slice(0, 2000)}`;
  }
  return `${String(step.type ?? 'part')}: ${JSON.stringify(step).slice(0, 1000)}`;
}

function buildInlineFallbackSummary(steps: MidGenerationCompactionInput['steps']): string {
  const toolCalls = steps.filter((step) => step.type === 'tool-call').length;
  const toolResults = steps.filter((step) => step.type === 'tool-result').length;
  const recent = steps.slice(-10).map((step) => `- [${step.type}] ${formatStepPreview(step).slice(0, 200)}`);
  return [
    'CHECKPOINT SUMMARY (fallback — AI summary unavailable)',
    '',
    `Completed ${toolCalls} tool calls with ${toolResults} results.`,
    '',
    'Recent activity:',
    ...recent,
  ].join('\n');
}

function splitInlineRetainedSteps(steps: MidGenerationCompactionInput['steps'], contextWindow: number) {
  const retainedBudget = Math.floor(contextWindow * INLINE_RETAINED_CONTEXT_RATIO);
  let tokensUsed = 0;
  let retainedCount = 0;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const stepTokens = Math.ceil(formatStepPreview(steps[i]).length / 4);
    if (tokensUsed + stepTokens > retainedBudget) break;
    tokensUsed += stepTokens;
    retainedCount += 1;
  }
  const keep = Math.max(retainedCount, 1);
  return {
    stepsToCompact: steps.slice(0, Math.max(0, steps.length - keep)),
    retainedSteps: steps.slice(Math.max(0, steps.length - keep)),
  };
}

function createInlineMidGenerationCompactor(logger: PinoLogger): Pick<MidGenerationCompactionService, 'compact'> {
  return {
    async compact(input: MidGenerationCompactionInput): Promise<MidGenerationCompactionResult> {
      const { stepsToCompact, retainedSteps } = splitInlineRetainedSteps(input.steps, input.contextWindow);
      if (isGenerationBlocked()) {
        return { summary: buildInlineFallbackSummary(stepsToCompact), retainedSteps, fallbackUsed: true };
      }
      const stepsText = stepsToCompact.map((step, index) => `[Step ${index + 1}] ${formatStepPreview(step)}`).join('\n\n');
      const prompt = [CODEX_COMPACTION_PROMPT, '', '## Your goal (for context)', input.userPrompt, '', '## Tool call history to summarize', stepsText].join(
        '\n',
      );
      try {
        const { generateText } = await loadAiRuntime();
        const maxOutputTokens = Math.min(INLINE_SUMMARY_MAX_TOKENS_CAP, Math.max(256, Math.floor(input.contextWindow * INLINE_SUMMARY_MAX_TOKENS_RATIO)));
        const generated = await generateText({
          model: input.model,
          messages: [{ role: 'user', content: prompt }],
          maxOutputTokens,
          temperature: 0.2,
        });
        const summary = generated.text.trim();
        if (summary) return { summary, retainedSteps, fallbackUsed: false };
      } catch (error) {
        logger.warn(`Inline mid-generation compaction failed, using fallback summary: ${error}`);
      }
      return { summary: buildInlineFallbackSummary(stepsToCompact), retainedSteps, fallbackUsed: true };
    },
  };
}

function toAssistantContentParts(content: ModelMessage['content']): Array<Record<string, unknown>> {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (Array.isArray(content)) return content.map((part) => ({ ...(part as Record<string, unknown>) }));
  return [];
}

/**
 * Consecutive assistant messages (e.g. after multiple Stop -> Play continuations
 * with no intervening tool/user row) are merged into one assistant message so
 * strict providers (Anthropic, Gemini, OpenAI-compatible gateways) never reject
 * back-to-back assistant roles.
 */
export function mergeAdjacentAssistantMessages(messages: ModelMessage[]): ModelMessage[] {
  const merged: ModelMessage[] = [];
  for (const message of messages) {
    const previous = merged.at(-1);
    if (message.role === 'assistant' && previous?.role === 'assistant') {
      const combinedParts = [...toAssistantContentParts(previous.content), ...toAssistantContentParts(message.content)];
      merged[merged.length - 1] = {
        ...previous,
        content: combinedParts.length > 0 ? (combinedParts as ModelMessage['content']) : '',
      } as ModelMessage;
      continue;
    }
    merged.push(message);
  }
  return merged;
}
