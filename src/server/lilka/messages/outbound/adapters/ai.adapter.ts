import { randomUUID } from 'node:crypto';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { type CallSettings, type ModelMessage, type TextStreamPart, type ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { BACKGROUND_PROCESS_SECTION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { wrapCognitiveMemoryTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-memory-write-tools';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { cognitiveOperationTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-operation-tools';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareInput,
  type TurnPrepareResult,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { resolveMemoryCandidates, resolveSubagentCandidates } from '@/server/lilka/cognitive-runtime/application/services/runtime-state-candidate-resolver';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { resolveCognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { withDecisionDeadline } from '@/server/lilka/cognitive-runtime/domain/services/decision-deadline';
import {
  decisionHasAuthority,
  hasDecisionCapabilities,
  isDecisionLed,
  isDecisionOnly,
} from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { resolveMemoryWriteOperation } from '@/server/lilka/cognitive-runtime/domain/services/memory-write-routing';
import { operationalDecisionConclusion } from '@/server/lilka/cognitive-runtime/domain/services/operational-decision-result';
import type { CognitiveOperation, CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { traceSourceReference } from '@/server/lilka/execution-traces/domain/services/trace-source-reference';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { CustomToolResolution } from '@/server/lilka/tools/domain/types/tool.types';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { filterToolRecord } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { applyAiCallSettingsPolicy } from '@/server/shared/modules/ai/ai-call-settings-policy';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { bindCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { bindCognitiveOperationEvents } from '@/server/shared/modules/ai/cognitive-operation-events';
import { bindWithoutSystem2, isSystem2Forbidden, System1OnlyUnsupportedError } from '@/server/shared/modules/ai/system2-execution-policy';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { resolveChildExecutionLimits } from '@/server/shared/types/cognitive-policy';
import {
  type AssistantGenerationResult,
  type AttachedSkillMetadata,
  isAdvisorStyleToolName,
  isStreamInterceptedToolName,
  type MessageStreamChunk,
  type ParsedUserPrompt,
  SUBAGENT_TOOL_NAMES,
  type SubagentDiscoveryContext,
  type SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AgentContract } from '../../domain/contracts/agent.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import { StepContextContract } from '../../domain/contracts/step-context.contract';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '../../domain/entities/message.entity';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { createSystem1RuntimeModel } from '../../domain/services/agent-execution-sequence';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context.formatter';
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
import { MidGenerationCompactionService } from '../../domain/services/mid-generation-compaction.service';
import { StableAgentLifecycle } from '../../domain/services/stable-agent-lifecycle';
import { buildSendTaskRouteCatalog } from '../../domain/services/send-task-route-validation';
import { drainSubagentStream } from '../../domain/services/subagent-discovery.helper';
import { hasSuccessfulCorrelatedToolResult } from '../../domain/services/task-control-tool-result';
import { type AiContextBudgetExceededError, AiStreamMapper, type AiStreamState, type ContextCompactionActivityEvent } from '../mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '../services/ai-stream-log-redactor.service';
import { buildClosedChildTools, CLOSED_DELEGATION_TOOL_NAME, createClosedChildBudget, resolveClosedDelegation } from './closed-child-tools';
import { type ClosedWorkflowContext, closedWorkflowCandidates, closeWorkflowTool, resolveClosedWorkflow } from './closed-workflow-tools';
import { createCognitiveExecutionModel, type ExecutionDecision, type ExecutionDecisionInput } from './cognitive-execution-model';
import { resolveConfiguredLegacyModel } from './cognitive-legacy-model';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';

type GenerateStreamParams = Parameters<AiContract['generateStream']>[0];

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
    private readonly advisorExecutor: AdvisorExecutorContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
    private readonly aiStreamMapper: AiStreamMapper,
    private readonly conversationHistoryWindow: ConversationHistoryWindowService,
    private readonly logRedactor: AiStreamLogRedactorService,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly midGenerationCompaction: MidGenerationCompactionService,
    private readonly githubCopilotStream: GitHubCopilotStreamAdapter,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly cognitiveCoordinator?: CognitiveRuntimeTurnCoordinator,
    @Optional() private readonly cognitiveModels?: CognitiveModelRouterService,
    @Optional() private readonly agents?: AgentContract,
    @Optional() private readonly stepContexts?: StepContextContract,
    @Optional() private readonly cognitiveTelemetry?: DecisionTelemetryService,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
  ) {}

  generateStream(params: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const policy = params.agent.cognitivePolicy ?? (params.childExecution ? resolveCognitivePolicy(params.agent).policy : null);
    const stream = bindCognitiveOperationEvents(bindCognitivePolicy(policy, this.generateStreamInternal(params)), { agentId: params.agent.id });
    const effective = isDecisionOnly(params.agent) || isSystem2Forbidden() ? bindWithoutSystem2(stream) : stream;
    let lifecycle: StableAgentLifecycle | undefined;
    try { lifecycle = this.moduleRef?.get(StableAgentLifecycle, { strict: false }); } catch {}
    if (!lifecycle) return effective;
    return lifecycle.executeStream({ boundary: 'model', operationId: params.modelCallId ?? params.generationRunId ?? randomUUID(), planRevision: 0, parentRunId: params.childExecution ? params.generationRunId : undefined, trigger: params.childExecution ? 'child' : 'conversation', signal: params.abortSignal }, effective) as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>;
  }

  private async *generateStreamInternal(inputParams: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    let params = inputParams;
    const decisionOnly = isDecisionOnly(params.agent);
    if (isSystem2Forbidden() && !decisionOnly) throw new System1OnlyUnsupportedError('generative_agent');
    if (decisionOnly) {
      if (!hasDecisionCapabilities(params.agent) || !this.cognitiveCoordinator) throw new System1OnlyUnsupportedError('decision_configuration');
      params = { ...params, model: createSystem1RuntimeModel(params.agent) };
    }
    if (params.agent.cognitivePolicy && !this.cognitiveModels) throw new CognitiveOperationUnsupportedError('loop', 'runtime_unavailable');
    const models = decisionOnly || params.agent.cognitivePolicy ? [params.model] : this.resolveModelSequence(params.model, params.agent.fallbackModels ?? []);
    this.logger.info(
      `taskId=${params.taskId ?? '<none>'} agent=${params.agent.name} model=${params.model.name} fallbackModels=[${models
        .slice(1)
        .map((model) => model.name)
        .join(', ')}]`,
    );
    const { agent, userSettings, parsedPrompt, history } = params;
    const child = params.childExecution;
    if (child && (child.depth > child.maxDepth || child.depth < 1)) throw new CognitiveOperationUnsupportedError('subagent_selection', 'max_depth');
    const childLimits = resolveChildExecutionLimits(agent.cognitivePolicy);
    const maxChildDepth = Math.min(childLimits.maxDepth, child?.maxDepth ?? childLimits.maxDepth);
    const executionContext: SubagentExecutionContext = {
      projectId: params.projectId,
      conversationId: params.conversationId,
      generationRunId: params.generationRunId,
      traceId: params.traceId,
      userProfileId: params.userProfileId,
      currentDepth: child?.depth ?? 0,
      maxDepth: maxChildDepth,
      ancestorDeniedEngines: child?.ancestorDeniedEngines,
    };
    const compressionBehavior =
      !params.childExecution && !agent.cognitivePolicy && !decisionOnly
        ? await this.systemBehaviors?.resolve('context-compression', params.projectId)
        : undefined;
    const compressionEnabled = !params.childExecution && !agent.cognitivePolicy && !decisionOnly && compressionBehavior?.enabled !== false;
    let resolvedCapabilities = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
    const toolAfterPlan = await resolveProjectToolAfterPlan(this.hookConfigurations, params.projectId);
    const customToolResolutions = new Map<string, CustomToolResolution>();
    // Advisor tools are synthetic and stream-intercepted. Derive the tool-name -> advisor binding
    // once so the tool set exposes them and the interception layer can resolve the fixed advisor.
    const advisorBindings = this.buildAdvisorBindings(resolvedCapabilities.toolPermissions);
    const goalText = parsedPrompt
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('\n')
      .trim();
    const closedChildBudget = createClosedChildBudget(childLimits.maxCalls, childLimits.maxConcurrent);
    let workflowContext: ClosedWorkflowContext | undefined;
    const authoredArguments = new Map<string, { toolName: string; input: Record<string, unknown> }>();
    const buildTools = async (capabilities: ResolvedAgentCapabilities, decorate = true): Promise<ToolSet> => {
      if (agent.cognitivePolicy && decisionOnly && params.taskContext?.stepId && this.stepContexts) {
        const step = await this.stepContexts.queryTaskStepContext(params.taskContext.stepId);
        if (step.agentId !== agent.id || step.agencyId !== params.taskContext.agencyId)
          throw new CognitiveOperationUnsupportedError('workflow_transition', 'step_assignment_changed');
        params.taskContext = {
          ...params.taskContext,
          allowedNextStepIds: step.allowedNextStepIds,
          finalStepId: step.finalStepId,
          failStepId: step.failStepId,
          stepCatalog: buildSendTaskRouteCatalog(step),
        };
      }
      const available = child
        ? await child.buildTools()
        : ((await this.toolSetBuilderContract.buildToolSet(capabilities.toolPermissions, {
            cognitivePolicy: agent.cognitivePolicy,
            engineCapabilities: {
              engineKind: models[0]?.provider?.name?.toLowerCase().includes('local') ? 'fast-local' : 'traditional',
              supportsTools: models[0]?.supportsTools ?? false,
              supportsStructuredToolResults: models[0]?.supportsTools ?? false,
            },
            onCustomToolResolution: (resolution) => customToolResolutions.set(resolution.ref ?? resolution.reasonCode, resolution),
            toolUseMode: agent.toolUseMode,
            skillUseMode: agent.skillUseMode,
            mcpUseMode: agent.mcpUseMode,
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
            // GitHub Copilot streams reject declaration-only tools (advisor/subagent tools are
            // intercepted, never executed by the registry), so do not expose them to a Copilot caller.
            subagentToolNames: models[0]?.provider?.name === 'github-copilot-account' ? [] : [...SUBAGENT_TOOL_NAMES],
            advisorBindings: models[0]?.provider?.name === 'github-copilot-account' ? {} : advisorBindings,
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
      if (agent.cognitivePolicy && this.cognitiveModels) {
        const roles = cognitiveOperationTools(agent.cognitivePolicy, this.cognitiveModels, { traceId: params.traceId, modelCallId: params.modelCallId });
        for (const [name, role] of Object.entries(roles)) {
          if (available[name]) throw new CognitiveOperationUnsupportedError('loop', 'reserved_tool_name');
          available[name] = role;
        }
      }
      if (decorate && agent.cognitivePolicy && isDecisionLed(agent)) {
        // Base tools already passed runtime permissions and the curation-task allowlist.
        // Refreshes build that same authorized surface without recursively decorating it.
        const authorizedBindings = (base: ToolSet, permissions: ResolvedAgentCapabilities['toolPermissions']) =>
          Object.fromEntries(Object.entries(this.buildAdvisorBindings(permissions)).filter(([name]) => Boolean(base[name])));
        const freshBase = async () => {
          const live = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
          return { capabilities: live, tools: await buildTools(live, false) };
        };
        const bindings = authorizedBindings(available, capabilities.toolPermissions);
        if (Object.keys(bindings).length || available.spawn_subagent) {
          const closedChildren = await buildClosedChildTools({
            parentAgent: agent,
            goal: goalText,
            depth: child?.depth ?? 0,
            maxDepth: maxChildDepth,
            budget: closedChildBudget,
            advisorBindings: bindings,
            loadAdvisor: async (id) => {
              if (!this.agents) throw new CognitiveOperationUnsupportedError('subagent_selection', 'agent_repository_unavailable');
              return this.agents.queryAgentById(id);
            },
            refreshAdvisorBindings: async () => {
              const fresh = await freshBase();
              return authorizedBindings(fresh.tools, fresh.capabilities.toolPermissions);
            },
            advisorExecutor: this.advisorExecutor,
            ...(available.spawn_subagent
              ? {
                  dynamic: {
                    executor: this.subagentExecutor,
                    model: models[0],
                    isStillPermitted: async () => Boolean((await freshBase()).tools.spawn_subagent),
                  },
                }
              : {}),
            userSettings,
            executionContext,
            abortSignal: params.abortSignal,
          });
          if (available[CLOSED_DELEGATION_TOOL_NAME]) throw new CognitiveOperationUnsupportedError('subagent_selection', 'reserved_tool_name');
          Object.assign(available, closedChildren);
        }
        const context = this.closedWorkflowContext(params);
        workflowContext = available.send_task ? context : undefined;
        if (context && available.send_task) {
          const closedTool = await closeWorkflowTool({
            tool: available.send_task,
            goal: goalText,
            context,
            refresh: async () => {
              const fresh = await freshBase();
              const current = this.closedWorkflowContext(params);
              if (!current) throw new CognitiveOperationUnsupportedError('workflow_transition', 'step_context_unavailable');
              return { context: current, tool: fresh.tools.send_task };
            },
          });
          if (closedTool) available.send_task = closedTool;
        }
      }
      if (decorate && this.cognitiveModels && agent.cognitivePolicy) {
        return wrapCognitiveMemoryTools({
          tools: available,
          policy: agent.cognitivePolicy,
          models: this.cognitiveModels,
          traceId: params.traceId,
          modelCallId: params.modelCallId,
          abortSignal: params.abortSignal,
          getCurrentTool: async (name) => {
            const live = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
            return (await buildTools(live, false))[name];
          },
          onArgumentsAuthored: (event) => {
            authoredArguments.set(event.toolCallId, { toolName: event.toolName, input: event.input });
          },
        });
      }
      return available;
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
        toolNames: Object.keys(preBuiltTools),
        toolMode: Object.keys(preBuiltTools).length ? (agent.toolUseMode === AgentCapabilityMode.DISCOVERY ? 'progressive' : 'direct') : 'none',
        skillNames: this.getAttachedSkills(resolvedCapabilities.skills).map((skill) => skill.name),
        skillMode: resolvedCapabilities.skills.length ? agent.skillUseMode : 'none',
        mcpNames: resolvedCapabilities.toolPermissions.filter((permission) => permission.mcp).map((permission) => permission.mcp?.name ?? ''),
        mcpMode: resolvedCapabilities.toolPermissions.some((permission) => permission.mcp) ? agent.mcpUseMode : 'none',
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
    let strategyHistory: ModelMessage[] = [];
    let previousStrategyState: AiStreamState | undefined;

    for (const [index, model] of models.entries()) {
      const configuredCap = userSettings.contextWindowCapTokens ?? null;
      const effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, configuredCap) ?? undefined;
      const effectiveModel = effectiveContextWindow === model.contextWindow ? model : ({ ...model, contextWindow: effectiveContextWindow } as ModelEntity);
      const state = previousStrategyState ?? this.aiStreamMapper.createState();
      state.generationMetrics = new GenerationMetrics();
      // A caller that owns the durable journal also owns the causal identity.
      // UUID fallback keeps standalone adapter consumers backwards compatible.
      const modelCallId = index === 0 && params.modelCallId ? params.modelCallId : randomUUID();
      const legacyChildModel = Boolean(child && !agent.cognitivePolicy && !decisionOnly);
      let legacyModelRequested = false;
      try {
        const settings = this.toCallSettings(model, agent, userSettings, params.abortSignal);
        if (child?.maxOutputTokens) settings.maxOutputTokens = child.maxOutputTokens;
        const tools = index === 0 ? preBuiltTools : await buildTools(resolvedCapabilities);
        const providerOptions = decisionOnly ? {} : this.buildProviderOptions(model, agent);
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
        const logicalMessages = [...this.toModelMessages(parsedPrompt, historyWindow), ...strategyHistory];

        const requestedDecisionControl = isDecisionLed(agent);
        const decisionControl = requestedDecisionControl && (Boolean(agent.cognitivePolicy) || model.provider?.name !== 'github-copilot-account');
        const strategyFallbackReason = decisionControl !== requestedDecisionControl ? 'transport_owns_loop' : undefined;
        const sdkSubagentTools = new Set<string>();
        const attachSubagentExecutors = (currentTools: ToolSet) => {
          for (const [name, tool] of Object.entries(currentTools)) {
            if (tool.execute && (isStreamInterceptedToolName(name) || name === CLOSED_DELEGATION_TOOL_NAME)) sdkSubagentTools.add(name);
          }
          if (child?.delegation === 'caller') return;
          if ((!decisionControl && !agent.cognitivePolicy) || !this.cognitiveCoordinator) return;
          for (const [name, tool] of Object.entries(currentTools)) {
            if (!isStreamInterceptedToolName(name) || tool.execute) continue;
            sdkSubagentTools.add(name);
            const adapter = this;
            // Preliminary results preserve child progress; the final result enters SDK history,
            // so the same loop returns control to System 1 after delegation.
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
                params.guideContext,
              );
              let next = await stream.next();
              while (!next.done) {
                yield { subagentEvent: next.value };
                next = await stream.next();
              }
              adapter.aiStreamMapper.captureSubagentResult(state, next.value);
              yield next.value.text;
            };
          }
        };
        attachSubagentExecutors(tools);
        const turnPromise = !decisionControl
          ? this.startCognitiveTurn({
              agent,
              goal: goalText,
              tools,
              conversationId: params.conversationId,
              taskId: params.taskId,
              projectId: params.projectId,
              modelCallId,
              traceId: params.traceId,
              toolPermissionCount: resolvedCapabilities.toolPermissions.length,
              toolPermissions: resolvedCapabilities.toolPermissions,
              memoryContext: params.memoryContext,
              injectMemory: true,
              abortSignal: params.abortSignal,
            })
          : null;
        // AUTHORITY agents can only skip the LLM's own tool-routing decision if we know the
        // materialized choice before the provider request goes out, so this is the one path that
        // awaits the cognitive turn inline. SHADOW/NONE stay non-blocking: turnPromise is only
        // consumed later, in finalizeCognitiveTurn, once the stream has already completed.
        const authorityTurn = turnPromise && decisionHasAuthority(agent) ? await turnPromise : null;
        const forcedToolName =
          !params.streamControls?.toolChoice && !params.streamControls?.activeTools ? authorityTurn?.materializedToolRouting?.toolName : undefined;
        const effectiveToolChoice = forcedToolName ? ({ type: 'tool' as const, toolName: forcedToolName } as const) : params.streamControls?.toolChoice;
        const effectiveActiveTools = forcedToolName ? [forcedToolName] : params.streamControls?.activeTools;

        const result = await this.buildStreamResult(settings, logicalMessages, model, tools, systemPrompt, instructionBlocks, providerOptions, {
          contextWindow: effectiveContextWindow,
          userPrompt: parsedPrompt
            .map((p) => (p.type === 'text' ? p.text : ''))
            .join('\n')
            .trim(),
          useCompaction: compressionEnabled,
          allowSystem2: !decisionOnly,
          cognitivePolicy: agent.cognitivePolicy ?? undefined,
          legacyChildOperation: legacyChildModel ? (decisionControl ? 'generation' : 'loop') : undefined,
          onLegacyModelInvocation: legacyChildModel
            ? async () => {
                if (legacyModelRequested) return;
                legacyModelRequested = true;
                await this.recordLegacyChildModel(params, model, modelCallId, 'requested');
              }
            : undefined,
          cognitiveModelCallId: modelCallId,
          maxToolSteps: child?.maxToolSteps,
          traceId: params.traceId,
          preflightPrompt: compressionBehavior?.prompts.preflight,
          taskId: params.taskId,
          stepId: params.taskContext?.stepId ?? undefined,
          conversationId: params.conversationId,
          projectId: params.projectId,
          modelId: model.id,
          providerKind: model.provider?.name ?? null,
          toolChoice: effectiveToolChoice,
          activeTools: effectiveActiveTools,
          initialToolChoiceOnly: Boolean(forcedToolName),
          initialClosedChoice:
            agent.cognitivePolicy && forcedToolName && authorityTurn?.prefilledToolArgs
              ? { toolName: forcedToolName, closedArgs: authorityTurn.prefilledToolArgs }
              : undefined,
          hasPriorExecutionResult: Boolean(
            previousStrategyState &&
              (previousStrategyState.accumulatedText.trim() || previousStrategyState.streamParts.some((part) => part.type === 'tool-result')),
          ),
          decideExecution:
            decisionControl && this.cognitiveCoordinator
              ? async (step) =>
                  this.prepareExecutionStep({
                    step,
                    params,
                    modelCallId,
                    tools,
                    workflowContext: () => workflowContext,
                    refreshTools: async () => {
                      resolvedCapabilities = await this.agentCapabilityResolver.resolve(agent.id, params.projectId as never);
                      const liveAdvisorBindings = this.buildAdvisorBindings(resolvedCapabilities.toolPermissions);
                      for (const name of Object.keys(advisorBindings)) delete advisorBindings[name];
                      Object.assign(advisorBindings, liveAdvisorBindings);
                      const refreshed = await buildTools(resolvedCapabilities);
                      attachSubagentExecutors(refreshed);
                      for (const name of Object.keys(tools)) {
                        if (!refreshed[name]) delete tools[name];
                        else tools[name] = refreshed[name];
                      }
                      return resolvedCapabilities;
                    },
                  })
              : undefined,
          onProviderRequest: async () => {
            await params.onProviderRequest?.();
            state.generationMetrics?.sent();
          },
          workingDirectory: params.context?.currentPath,
          abortSignal: params.abortSignal,
        });
        this.logger.info(`[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}]`);

        if (params.onContextReady) {
          try {
            const snapshotTools = Object.keys(tools).map((name) => {
              const t = tools[name] as ToolContextSnapshot;
              return { name, description: t.description || '', parameters: t.parameters || t.inputSchema || {} };
            });
            const snapshotProviderOptions = this.withoutProviderInstructions(providerOptions);
            await params.onContextReady({
              modelInput: {
                ...(systemPrompt.trim() ? { systemPrompt: systemPrompt.trim() } : {}),
                ...(instructionBlocks.length ? { instructionContexts: snapshotInstructionBlocks(instructionBlocks) } : {}),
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
                cognitivePolicy: agent.cognitivePolicy ? { source: 'explicit', policy: agent.cognitivePolicy } : { source: 'legacy' },
                composition: {
                  requestedController: requestedDecisionControl ? 'closed' : 'generative',
                  effectiveController: decisionControl ? 'closed' : 'generative',
                  primaryEngines: agent.cognitivePolicy?.routes.loop?.engines ?? [],
                  ...(strategyFallbackReason ? { fallbackReason: strategyFallbackReason } : {}),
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
                  ...((effectiveActiveTools ?? Object.keys(tools)).length ? { activeTools: effectiveActiveTools ?? Object.keys(tools) } : {}),
                },
                ...(customToolResolutions.size ? { customToolResolutions: [...customToolResolutions.values()] } : {}),
                ...(params.guideContext
                  ? {
                      guides: {
                        available: [...params.guideContext.injected, ...params.guideContext.discoverable].map((guide) => ({
                          id: guide.id,
                          name: guide.name,
                          type: guide.kind,
                          loading: guide.loading,
                          version: guide.version,
                          hash: guide.hash,
                          selected: params.guideContext?.injected.some((item) => item.id === guide.id) ?? false,
                          reasons: guide.reasons,
                          estimatedTokens: 'content' in guide && typeof guide.content === 'string' ? Math.ceil(guide.content.length / 4) : 0,
                        })),
                        failures: params.guideContext.failures,
                      },
                    }
                  : {}),
                effectivePermissions: {
                  toolUseMode: agent.toolUseMode,
                  skillUseMode: agent.skillUseMode,
                  mcpUseMode: agent.mcpUseMode,
                  toolPermissionCount: resolvedCapabilities.toolPermissions.length,
                },
                ...(resolvedCapabilities.skills.length ? { skills: this.getAttachedSkills(resolvedCapabilities.skills) } : {}),
                modelCallId,
              },
            });
          } catch (err) {
            this.logger.error(`Failed to invoke onContextReady: ${err}`);
          }
        }

        const modelAttempt = { attempt: index + 1, modelId: model.id, modelName: model.name, modelCallId };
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
          params.guideContext,
          sdkSubagentTools,
          child?.delegation === 'caller',
          authoredArguments,
        );
        yield* this.tryFallbackText(result, state);
        this.assertMeaningfulGeneration(params, agent, state);

        await this.finalizeCognitiveTurn(turnPromise, agent, state, modelCallId, params.traceId);
        if (legacyModelRequested) await this.recordLegacyChildModel(params, model, modelCallId, 'completed');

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
        if (legacyModelRequested) await this.recordLegacyChildModel(params, model, modelCallId, 'rejected', this.isAbortError(error) ? 'cancelled' : 'error');
        if (!decisionOnly && this.canTryNextModel(error, index, models.length)) {
          if (isDecisionLed(agent)) {
            previousStrategyState = state;
            strategyHistory = this.toAssistantHistoryMessages(
              Object.assign(new MessageEntity(), {
                content: state.accumulatedText,
                streamParts: state.streamParts,
              }),
            );
          }
          this.logger.warn(
            `[stream:model-fallback] agent="${agent.name}" failedModel="${model.name}" nextModel="${models[index + 1].name}" reason="${AiAdapter.rateLimitErrorMessage(
              lastError,
            )}"`,
          );
          const fallback = { type: 'provider-fallback' as const, from: model.name, to: models[index + 1].name, providerType: 'model' as const };
          if (legacyModelRequested) await this.recordLegacyChildModel(params, model, modelCallId, 'fallback', 'error', models[index + 1]);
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

  private async recordLegacyChildModel(
    params: GenerateStreamParams,
    model: ModelEntity,
    modelCallId: string,
    outcome: 'requested' | 'completed' | 'rejected' | 'fallback',
    reason?: string,
    destination?: ModelEntity,
  ): Promise<void> {
    await this.cognitiveTelemetry?.recordCognitiveOperation({
      operation: isDecisionLed(params.agent) ? 'generation' : 'loop',
      engine: { kind: 'model', id: model.id },
      engineName: model.name,
      agentId: params.agent.id,
      source: 'legacy',
      outcome,
      reason,
      destination: destination ? { kind: 'model', id: destination.id } : undefined,
      destinationName: destination?.name,
      traceId: params.traceId,
      modelCallId,
    });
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
    advisorBindings?: Record<string, { advisorAgentId: string; advisorName: string; advisorPolicy?: AdvisorPolicy | null }>,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    sdkSubagentTools = new Set<string>(),
    callerOwnsDelegation = false,
    authoredArguments = new Map<string, { toolName: string; input: Record<string, unknown> }>(),
  ): AsyncGenerator<MessageStreamChunk> {
    for await (const chunk of result.fullStream) {
      yield* this.drainAuthoredArguments(authoredArguments, state, onStreamPart);
      if (isContextCompactionActivityEvent(chunk)) {
        const activity = chunk as MessageStreamChunk;
        state.streamParts.push({ ...activity, occurredAt: new Date().toISOString() });
        await onStreamPart?.(activity);
        yield activity;
        continue;
      }
      if (this.isSdkSubagentResult(chunk, sdkSubagentTools)) {
        const event = this.readSdkSubagentEvent(chunk.output);
        if (event) {
          state.streamParts.push({ ...event, occurredAt: new Date().toISOString() });
          await onStreamPart?.(event);
          yield event;
        }
        continue;
      }
      this.logChunk(chunk);
      if (chunk.type === 'error' && !this.isAbortError(chunk.error)) {
        await onStreamPart?.(this.aiStreamMapper.normalizeChunk(chunk));
        throw new AiModelFallbackError(chunk.error);
      }
      this.aiStreamMapper.captureChunk(chunk, state);

      if (!callerOwnsDelegation && this.shouldInterceptSubagentCall(chunk, model, sdkSubagentTools)) {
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
          guideContext,
        );
        this.aiStreamMapper.captureSubagentResult(state, subagentResult);
        continue;
      }

      const mapped = this.aiStreamMapper.normalizeChunk(chunk);
      const normalized = ['tool-call', 'tool-result', 'tool-error'].includes(mapped.type) ? { ...mapped, occurredAt: new Date().toISOString() } : mapped;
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
      const correction: MessageStreamChunk = { type: 'tool-call', toolCallId, toolName: value.toolName, input: value.input, inputReplaced: true };
      state.streamParts.push(correction);
      authored.delete(toolCallId);
      await onStreamPart?.(correction);
      yield correction;
    }
  }

  private isSdkSubagentResult(chunk: TextStreamPart<ToolSet>, sdkTools: Set<string>): chunk is Extract<TextStreamPart<ToolSet>, { type: 'tool-result' }> {
    return chunk.type === 'tool-result' && Boolean(chunk.preliminary) && sdkTools.has(chunk.toolName);
  }

  private readSdkSubagentEvent(output: unknown): MessageStreamChunk | undefined {
    if (!output || typeof output !== 'object' || !('subagentEvent' in output)) return undefined;
    return output.subagentEvent as MessageStreamChunk;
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
    const args = input as {
      prompt?: string;
      systemPrompt?: string;
      objective?: string;
      suggestedTasks?: string[];
      leaderSystemPrompt?: string;
      question?: string;
      context?: string;
    };

    if (isAdvisorStyleToolName(toolName)) {
      const binding = advisorBindings?.[toolName];
      if (!binding) {
        // The model called an advisor tool that is not bound (e.g. permission removed mid-stream).
        return { text: `Error: advisor tool "${toolName}" is not available for this agent.` };
      }
      return yield* this.advisorExecutor.consultAdvisorStream({
        callerAgent: agent,
        advisorRef: { id: binding.advisorAgentId as UUID },
        question: args.question ?? '',
        context: args.context,
        depth: (executionContext?.currentDepth ?? 0) + 1,
        userSettings,
        guideContext,
        abortSignal,
        executionContext,
      });
    }

    const stream =
      toolName === 'spawn_subagent'
        ? this.subagentExecutor.executeSubagentStream({
            parentAgent: agent,
            model,
            prompt: args.prompt ?? '',
            systemPrompt: args.systemPrompt ?? '',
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
            objective: args.objective ?? '',
            suggestedTasks: args.suggestedTasks ?? [],
            leaderSystemPrompt: args.leaderSystemPrompt ?? '',
            depth: (executionContext?.currentDepth ?? 0) + 1,
            userSettings,
            memoryContext,
            sessionContext,
            guideContext,
            abortSignal,
            executionContext,
          });

    return yield* stream;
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
      initialToolChoiceOnly?: boolean;
      initialClosedChoice?: { toolName: string; closedArgs: Record<string, unknown> };
      onProviderRequest?: () => Promise<void> | void;
      taskId?: string;
      stepId?: string | null;
      conversationId?: string;
      projectId?: string;
      modelId?: string;
      providerKind?: string | null;
      workingDirectory?: string;
      abortSignal?: AbortSignal;
      hasPriorExecutionResult?: boolean;
      allowSystem2?: boolean;
      cognitivePolicy?: CognitivePolicy;
      legacyChildOperation?: 'loop' | 'generation';
      onLegacyModelInvocation?: () => Promise<void>;
      cognitiveModelCallId?: string;
      maxToolSteps?: number;
      traceId?: string;
      decideExecution?: (input: ExecutionDecisionInput) => Promise<ExecutionDecision>;
    },
  ) {
    if (!options?.cognitivePolicy && options?.allowSystem2 !== false && model.provider?.name === 'github-copilot-account') {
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
          configuredInvocation: options?.legacyChildOperation
            ? { engine: { kind: 'model', id: model.id }, operation: options.legacyChildOperation, onInvoke: options.onLegacyModelInvocation }
            : undefined,
        }),
        text: Promise.resolve(''),
      } as Awaited<ReturnType<AiStreamMapper['buildStreamResult']>>;
    }
    const policy = options?.cognitivePolicy;
    const loopPolicy = policy?.routes.loop
      ? {
          ...policy,
          routes: {
            ...policy.routes,
            loop: { ...policy.routes.loop, engines: policy.routes.loop.engines.filter((engine) => engine.kind === 'model' && engine.id === model.id) },
          },
        }
      : policy;
    const modelRouter = this.cognitiveModels;
    const operationModel =
      policy && modelRouter
        ? async (operation: CognitiveOperation): Promise<LanguageModelV3> =>
            modelRouter.createModel(operation === 'loop' && loopPolicy ? loopPolicy : policy, operation, {
              traceId: options?.traceId,
              modelCallId: options?.cognitiveModelCallId,
            })
        : undefined;
    const modelInstance =
      options?.allowSystem2 === false || policy?.controller === 'closed'
        ? undefined
        : loopPolicy && this.cognitiveModels
          ? this.cognitiveModels.createModel(loopPolicy, 'loop', { traceId: options?.traceId, modelCallId: options?.cognitiveModelCallId })
          : options?.legacyChildOperation
            ? await resolveConfiguredLegacyModel(
                { kind: 'model', id: model.id },
                () => this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model)),
                options.onLegacyModelInvocation,
                options.legacyChildOperation,
              )
            : await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model));
    let initialApplied = false;
    const decideExecution =
      options?.decideExecution ??
      (options?.initialClosedChoice
        ? async ({ phase }: ExecutionDecisionInput): Promise<ExecutionDecision> => {
            if (phase === 'after_generation') return { kind: 'done' };
            const selected = initialApplied ? undefined : options.initialClosedChoice;
            initialApplied = true;
            return { kind: 'system2', operation: 'loop', ...selected };
          }
        : undefined);
    const executionModel = decideExecution
      ? await createCognitiveExecutionModel({
          model: modelInstance,
          allowSystem2: options?.allowSystem2,
          resolveOperationModel: operationModel,
          strictDecisions: Boolean(policy),
          tools,
          decide: decideExecution,
          hasPriorExecutionResult: options?.hasPriorExecutionResult,
          onProviderRequest: options?.onProviderRequest,
          abortSignal: options?.abortSignal,
        })
      : modelInstance;
    if (!executionModel) throw new System1OnlyUnsupportedError('decision_configuration');
    const buildInput = {
      settings,
      model: executionModel,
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
      initialToolChoiceOnly: options?.initialToolChoiceOnly,
      maxToolSteps: options?.maxToolSteps,
      onProviderRequest: decideExecution ? undefined : options?.onProviderRequest,
      recoverFromContextBudget:
        options?.useCompaction && modelInstance
          ? (error: AiContextBudgetExceededError) =>
              this.compactInitialMessages(buildInput.messages, modelInstance, error, options.preflightPrompt, {
                taskId: options.taskId,
                stepId: options.stepId,
                conversationId: options.conversationId,
                projectId: options.projectId,
                modelId: options.modelId,
                providerKind: options.providerKind,
              })
          : undefined,
    };

    if (options?.useCompaction && options.contextWindow && options.contextWindow > 0 && options.userPrompt) {
      return {
        fullStream: this.aiStreamMapper.streamWithCompaction({
          buildInput,
          compactionService: this.midGenerationCompaction,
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

  private async compactInitialMessages(
    messages: ModelMessage[],
    model: Parameters<AiStreamMapper['buildStreamResult']>[0]['model'],
    error: AiContextBudgetExceededError,
    configuredPrompt?: string,
    audit?: { taskId?: string; stepId?: string | null; conversationId?: string; projectId?: string; modelId?: string; providerKind?: string | null },
  ): Promise<{ messages: ModelMessage[]; summary: string; fallbackUsed: boolean; modelCallId?: string }> {
    const currentPromptIndex = messages.findLastIndex((message) => message.role === 'user');
    if (currentPromptIndex <= 0) {
      throw new Error(
        `LILKA_CONTEXT_PREPARATION_FAILED: o request mínimo ocupa cerca de ${error.estimatedInputTokens} tokens para um limite seguro de ${error.safeInputTokens}`,
      );
    }

    const previousContext = messages.slice(0, currentPromptIndex);
    const currentPrompt = messages.slice(currentPromptIndex);
    const { generateText } = await loadAiRuntime();
    const trace = audit?.taskId
      ? await this.executionTraces?.ensureTaskTrace(audit.taskId)
      : audit?.projectId && audit.conversationId
        ? await this.executionTraces?.ensureConversationTrace({ projectId: audit.projectId, conversationId: audit.conversationId })
        : null;
    const journalCall =
      trace && this.executionJournal
        ? await this.executionJournal.startModelCall({
            executionId: trace.id,
            idempotencyKey: `preflight-compaction:${audit?.stepId ?? 'conversation'}:${error.estimatedInputTokens}:${error.safeInputTokens}`,
            phase: 'compaction',
            providerKind: audit?.providerKind,
            modelId: audit?.modelId,
          })
        : null;
    if (journalCall && audit?.taskId) {
      await this.executionTraces?.captureTaskContext(audit.taskId, {
        stepId: audit.stepId,
        modelCallId: journalCall.id,
        context: {
          kind: 'context-compaction-request',
          scope: 'preflight',
          messages: [{ role: 'user', content: configuredPrompt ?? CODEX_COMPACTION_PROMPT }, ...previousContext],
        },
      });
    } else if (journalCall && trace) {
      await this.executionTraces?.captureConversationContext(trace.id, {
        modelCallId: journalCall.id,
        context: {
          kind: 'context-compaction-request',
          scope: 'preflight',
          messages: [{ role: 'user', content: configuredPrompt ?? CODEX_COMPACTION_PROMPT }, ...previousContext],
        },
      });
    }
    if (journalCall) await this.executionJournal?.markModelCallSent(journalCall.id);
    let summary: string;
    let fallbackUsed = false;
    try {
      const result = await generateText({
        model,
        messages: [
          {
            role: 'user',
            content: [configuredPrompt ?? CODEX_COMPACTION_PROMPT, JSON.stringify(previousContext)].join('\n\n'),
          },
        ],
        maxOutputTokens: Math.max(256, Math.min(1_200, Math.floor(error.safeInputTokens * 0.25))),
        temperature: 0.2,
      });
      summary = result.text.trim();
      if (!summary) throw new Error('a compactação retornou um resumo vazio');
      if (journalCall) await this.executionJournal?.closeModelCall(journalCall.id, 'completed', { summary, usage: result.usage });
    } catch (compactionError) {
      fallbackUsed = true;
      this.logger.warn(`Automatic preflight context compaction failed; using bounded local handoff: ${compactionError}`);
      const maxChars = Math.max(800, Math.floor(error.safeInputTokens * 1.5));
      summary = this.buildStructuredPreflightFallback(previousContext, maxChars);
      if (journalCall) {
        await this.executionJournal?.closeModelCall(journalCall.id, 'failed', {
          error: compactionError instanceof Error ? compactionError.message : String(compactionError),
        });
      }
    }

    this.logger.info(
      `Recovered context budget before provider request: ${JSON.stringify({ estimatedInputTokens: error.estimatedInputTokens, safeInputTokens: error.safeInputTokens, previousMessages: previousContext.length })}`,
    );
    return {
      messages: [{ role: 'assistant', content: summary }, ...currentPrompt],
      summary,
      fallbackUsed,
      modelCallId: journalCall?.id,
    };
  }

  private buildStructuredPreflightFallback(messages: ModelMessage[], maxChars: number): string {
    const completeMessages: string[] = [];
    let used = 0;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const serialized = JSON.stringify(messages[index]);
      if (used + serialized.length > maxChars && completeMessages.length > 0) break;
      const bounded = serialized.length > maxChars ? serialized.slice(serialized.length - maxChars) : serialized;
      completeMessages.unshift(bounded);
      used += bounded.length;
    }
    const omitted = Math.max(0, messages.length - completeMessages.length);
    return [omitted > 0 ? `${omitted} earlier message(s) omitted due to the context limit.` : '', ...completeMessages].filter(Boolean).join('\n\n');
  }

  private async buildPromptContext(
    agent: AgentEntity,
    resolvedCapabilities: ResolvedAgentCapabilities,
    agencyContext?: string,
    memoryContext?: MemoryContextBundle,
    conversationContext?: string,
    sessionContext?: string,
  ): Promise<{ systemPrompt: string; instructionBlocks: InstructionBlock[] }> {
    const toolInstructions = agent.toolUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryToolInstructions() : '';
    const discoverySkillInstructions =
      agent.skillUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.querySkillInstructions() : '';
    const mcpInstructions = agent.mcpUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryMcpInstructions() : '';

    const operational = [
      agent.toolExecutionMode === ToolExecutionMode.ASYNC ? BACKGROUND_PROCESS_SECTION : '',
      toolInstructions,
      discoverySkillInstructions,
      mcpInstructions,
      agencyContext?.trim() || '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const skillBlocks =
      agent.skillUseMode === AgentCapabilityMode.DIRECT
        ? buildDirectSkillInstructionBlocks(resolvedCapabilities.skills, { includeSkillMarkdown: agent.injectSkillMarkdown ?? false }).map((block) => ({
            ...block,
            source: block.source as InstructionBlock['source'],
          }))
        : [];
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

  private snapshotCallSettings(settings: CallSettings): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(settings)
        .filter(([key, value]) => key !== 'abortSignal' && typeof value !== 'function')
        .map(([key, value]) => [key, value]),
    );
  }

  private toCallSettings(model: ModelEntity, agent: AgentEntity | undefined, userSettings: UserSettingsEntity, abortSignal?: AbortSignal): CallSettings {
    // Local inference speed is hardware/model dependent and can legitimately
    // spend minutes producing reasoning before visible text. A fixed wall-clock
    // timeout aborts healthy LM Studio streams; the caller's cancellation signal
    // remains attached so Stop and task cancellation still work.
    // Stream liveness is enforced by the orchestration layer as a resettable
    // idle timeout. A wall-clock timeout here would abort healthy long streams.
    return applyAiCallSettingsPolicy(model, {
      ...(agent?.cognitivePolicy ? { maxRetries: 0 } : {}),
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

  private async *tryFallbackText(result: Awaited<ReturnType<AiStreamMapper['buildStreamResult']>>, state: AiStreamState): AsyncGenerator<MessageStreamChunk> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (!finalText) return;
      const chunk = this.aiStreamMapper.captureFallbackText(finalText, state);
      yield this.aiStreamMapper.normalizeChunk(chunk);
      this.logger.info(`[stream:fallback] used result.text, length=${finalText.length}`);
    } catch (err) {
      if (!this.isAbortError(err)) {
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

  private logChunk(chunk: TextStreamPart<ToolSet>): void {
    const message = this.logRedactor.formatChunk(chunk);
    if (!message) return;
    if (chunk.type === 'error') {
      this.logger.error(message);
      return;
    }
    this.logger.info(message);
  }

  /** The SDK still owns validation/execution/history; this callback only selects its next step. */
  private async prepareExecutionStep(input: {
    step: ExecutionDecisionInput;
    params: GenerateStreamParams;
    modelCallId: string;
    tools: ToolSet;
    refreshTools: () => Promise<ResolvedAgentCapabilities>;
    workflowContext?: () => ClosedWorkflowContext | undefined;
  }): Promise<ExecutionDecision> {
    const { step, params } = input;
    const decisionOnly = isDecisionOnly(params.agent);
    const coordinator = this.cognitiveCoordinator;
    if (!coordinator) return { kind: 'system2' };
    const permittedTools = (step.params.tools ?? []).filter((tool) => tool.type === 'function');
    const refreshCapabilities: NonNullable<TurnPrepareInput['refreshCapabilities']> = async () => {
      const [capabilities, project] = await Promise.all([input.refreshTools(), this.resolveActiveProject(params.projectId)]);
      const tools = permittedTools.filter((tool) => Boolean(input.tools[tool.name]));
      const advisorIds = new Set(
        Object.entries(this.buildAdvisorBindings(capabilities.toolPermissions))
          .filter(
            ([name]) => tools.some((tool) => tool.name === name) && (!params.agent.cognitivePolicy || !decisionOnly || Boolean(input.tools[name].execute)),
          )
          .map(([, binding]) => binding.advisorAgentId),
      );
      const workflow = input.workflowContext?.();
      return {
        availableTools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description ?? '',
          ...(params.agent.cognitivePolicy && decisionOnly && tool.name === CLOSED_DELEGATION_TOOL_NAME ? { selectionPath: 'delegation' as const } : {}),
        })),
        toolArgumentSchemas: Object.fromEntries(
          await Promise.all(
            tools.map(async (tool) => {
              const snapshot = input.tools[tool.name] as ToolContextSnapshot;
              const { asSchema } = await loadAiRuntime();
              const liveSchema = snapshot.parameters ?? (await asSchema(input.tools[tool.name].inputSchema).jsonSchema);
              return [tool.name, liveSchema];
            }),
          ),
        ),
        availableAgents: resolveSubagentCandidates({ toolPermissions: capabilities.toolPermissions }).filter((agent) => advisorIds.has(agent.agentId)),
        workflowTransitions: workflow && tools.some((tool) => tool.name === 'send_task') ? closedWorkflowCandidates(workflow) : undefined,
        memoryCandidates: params.agent.cognitivePolicy
          ? undefined
          : resolveMemoryCandidates({
              injectMemory: true,
              projectId: params.projectId,
              memoryContext: params.memoryContext,
              conversationId: params.conversationId,
            }),
        toolPermissionCount: capabilities.toolPermissions.length,
      };
    };
    const capabilities = await withDecisionDeadline(refreshCapabilities, params.agent.decisionPolicy?.inlineTimeoutMs, step.abortSignal);
    const turn = await coordinator.prepareTurn({
      agent: params.agent,
      ...(params.agent.cognitivePolicy
        ? { domains: ['tool_routing', 'tool_args_closed', 'subagent_routing', 'workflow_transition'] as TurnPrepareInput['domains'] }
        : {}),
      goal: params.parsedPrompt
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n'),
      ...capabilities,
      conversationId: params.conversationId,
      taskId: params.taskId,
      stepId: params.taskContext?.stepId ?? undefined,
      agencyId: params.taskContext?.agencyId ?? undefined,
      projectId: params.projectId,
      modelCallId: input.modelCallId,
      traceId: params.traceId,
      abortSignal: step.abortSignal,
      constraints: {
        allowCompletion: step.allowCompletion || Boolean(params.agent.cognitivePolicy),
        ...(decisionOnly ? { allowSystem2: false } : {}),
        maxSubagentDepth: 3,
        maxParallelSubagents: 3,
      },
      artifacts: step.params.prompt
        .filter((message) => message.role !== 'system')
        .slice(-12)
        .map((message) => ({
          kind: message.role,
          summary: JSON.stringify(message.content).slice(-16000),
        })),
      refreshCapabilities,
    });
    // A configured fallback already produced a result; repeated selector failure must not regenerate it.
    if (step.phase === 'after_generation' && turn.escalationOperation) return { kind: 'done' };
    if (params.agent.cognitivePolicy && turn.unsupportedReason) throw new CognitiveOperationUnsupportedError('loop', turn.unsupportedReason);
    if (params.agent.cognitivePolicy && decisionOnly) {
      const delegated = resolveClosedDelegation(turn.materializedSubagentRouting, input.tools);
      if (delegated) return delegated;
      const workflow = input.workflowContext?.();
      const transitioned = workflow
        ? resolveClosedWorkflow(
            turn.materializedWorkflowTransition,
            input.tools,
            params.parsedPrompt
              .filter((part) => part.type === 'text')
              .map((part) => part.text)
              .join('\n')
              .trim(),
            workflow,
          )
        : undefined;
      if (transitioned) return transitioned;
    }
    const rejected = decisionOnly ? this.closedTurnRejection(turn) : undefined;
    if (rejected) return rejected;
    if (turn.routingAction === 'DONE' && (step.allowCompletion || params.agent.cognitivePolicy))
      return { kind: 'done', ...(params.agent.cognitivePolicy ? { result: operationalDecisionConclusion(turn.shadowRecords) } : {}) };
    const toolName = turn.materializedToolRouting?.toolName;
    const closedArgs = turn.prefilledToolArgs ?? {};
    if (toolName && input.tools[toolName]) {
      const schema = capabilities.toolArgumentSchemas?.[toolName];
      const required = Array.isArray(schema?.required) ? schema.required : [];
      if (input.tools[toolName].execute && required.every((name) => typeof name === 'string' && Object.hasOwn(closedArgs, name))) {
        return { kind: 'tool', toolName, input: closedArgs };
      }
      if (decisionOnly) return { kind: 'unsupported', reason: input.tools[toolName].execute ? 'open_arguments' : 'unsupported_executor', toolName };
      if (params.agent.cognitivePolicy) {
        const route = params.agent.cognitivePolicy.routes.tool_arguments;
        const operation =
          (schema ? resolveMemoryWriteOperation(params.agent.cognitivePolicy, toolName, schema) : undefined) ??
          turn.escalationOperation ??
          (route?.fallbackOn.includes('unsupported') ? route.escalateTo : undefined);
        if (!operation) throw new CognitiveOperationUnsupportedError('tool_arguments', 'open_arguments');
        return { kind: 'system2', operation, toolName, closedArgs };
      }
      return { kind: 'system2', toolName, closedArgs };
    }
    if (decisionOnly) return { kind: 'unsupported', reason: turn.routingAction === 'UNSUPPORTED' ? 'unsupported_action' : 'decision_unavailable' };
    if (params.agent.cognitivePolicy && !turn.escalationOperation) throw new CognitiveOperationUnsupportedError('loop', 'no_declared_escalation');
    const guidance = JSON.stringify({
      subagents: turn.materializedSubagentRouting,
      memory: turn.materializedMemoryRouting,
      workflow: turn.materializedWorkflowTransition,
    });
    return {
      kind: 'system2',
      operation: turn.escalationOperation,
      ...(guidance !== '{}'
        ? { guidance: `Runtime-selected closed decisions: ${guidance}. Generate any required open content using only the available tools.` }
        : {}),
    };
  }

  private closedWorkflowContext(params: GenerateStreamParams): ClosedWorkflowContext | undefined {
    const context = params.taskContext;
    if (!context?.stepId || !context.completionMode || !context.stepCatalog) return undefined;
    return {
      completionMode: context.completionMode,
      finalStepId: context.finalStepId,
      failStepId: context.failStepId,
      allowedNextStepIds: context.allowedNextStepIds,
      catalog: context.stepCatalog,
    };
  }

  private closedTurnRejection(turn: TurnPrepareResult): ExecutionDecision | undefined {
    if (turn.unsupportedReason) return { kind: 'unsupported', reason: turn.unsupportedReason };
    const unhandledPlans = [turn.materializedMemoryRouting, turn.materializedSubagentRouting, turn.materializedWorkflowTransition];
    if (unhandledPlans.some(Boolean)) return { kind: 'unsupported', reason: 'unsupported_executor' };
    return undefined;
  }

  private startCognitiveTurn(input: {
    agent: AgentEntity;
    goal: string;
    tools: ToolSet;
    conversationId?: string;
    taskId?: string;
    projectId?: string;
    modelCallId: string;
    traceId?: string;
    toolPermissionCount: number;
    toolPermissions: ResolvedAgentCapabilities['toolPermissions'];
    memoryContext?: MemoryContextBundle;
    injectMemory?: boolean | null;
    abortSignal?: AbortSignal;
  }): Promise<TurnPrepareResult | null> | null {
    if (!hasDecisionCapabilities(input.agent) || !this.cognitiveCoordinator?.shouldParticipate(input.agent)) {
      return null;
    }

    const filteredTools = filterToolRecord(input.tools, input.agent.cognitivePolicy ?? null);
    const availableTools = Object.entries(filteredTools).map(([name, tool]) => {
      const snapshot = tool as ToolContextSnapshot;
      return {
        name,
        description: snapshot.description ?? '',
      };
    });

    const toolArgumentSchemas = Object.fromEntries(
      Object.entries(filteredTools).map(([name, tool]) => {
        const snapshot = tool as ToolContextSnapshot;
        const raw = snapshot.parameters ?? snapshot.inputSchema ?? {};
        return [name, (raw && typeof raw === 'object' && 'jsonSchema' in raw ? raw.jsonSchema : raw) as Record<string, unknown>];
      }),
    );

    return this.cognitiveCoordinator.prepareTurn({
      agent: input.agent,
      ...(input.agent.cognitivePolicy ? { domains: ['tool_routing', 'tool_args_closed', 'subagent_routing'] as TurnPrepareInput['domains'] } : {}),
      goal: input.goal,
      availableTools,
      toolArgumentSchemas,
      availableAgents: resolveSubagentCandidates({ toolPermissions: input.toolPermissions }),
      memoryCandidates: input.agent.cognitivePolicy
        ? undefined
        : resolveMemoryCandidates({
            injectMemory: input.injectMemory ?? undefined,
            projectId: input.projectId,
            memoryContext: input.memoryContext,
            conversationId: input.conversationId,
          }),
      conversationId: input.conversationId,
      taskId: input.taskId,
      projectId: input.projectId,
      modelCallId: input.modelCallId,
      traceId: input.traceId,
      toolPermissionCount: input.toolPermissionCount,
      abortSignal: input.abortSignal,
    });
  }

  private async finalizeCognitiveTurn(
    turnPromise: Promise<TurnPrepareResult | null> | null,
    agent: AgentEntity,
    state: AiStreamState,
    modelCallId: string,
    traceId?: string,
  ): Promise<void> {
    if (!turnPromise || !this.cognitiveCoordinator) return;

    const turn = await turnPromise;
    if (!turn) return;

    const firstToolCall = state.streamParts.find((part) => part.type === 'tool-call') as { toolName?: string } | undefined;
    await this.cognitiveCoordinator.finalizeShadow({
      agent,
      shadowRecords: turn.shadowRecords,
      actualToolName: firstToolCall?.toolName ?? null,
      traceId,
      modelCallId,
    });
  }
}

function isContextCompactionActivityEvent(chunk: TextStreamPart<ToolSet> | ContextCompactionActivityEvent): chunk is ContextCompactionActivityEvent {
  return chunk.type === 'context-compaction-started' || chunk.type === 'context-compaction-completed' || chunk.type === 'context-compaction-failed';
}
