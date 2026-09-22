import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { CapabilityEffectGuardService } from '@/server/lilka/cognitive-runtime/application/services/capability-effect-guard.service';
import type {
  ClosedExecutionInput,
  ClosedExecutionResult,
  ClosedExecutionTraceEntry,
  ClosedObservation,
} from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { decisionProviderCapabilities } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import {
  type CapabilityProposal,
  CapabilityProposalBuilderService,
} from '@/server/lilka/cognitive-runtime/domain/services/capability-proposal-builder.service';
import {
  type ArgumentSource,
  ArgumentSourceSchema,
  ClosedArgumentResolverService,
} from '@/server/lilka/cognitive-runtime/domain/services/closed-argument-resolver.service';
import { cognitiveFallbackTrigger } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-fallback';
import { resolveCognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import { TypedDecisionQuestionService } from '@/server/lilka/cognitive-runtime/domain/services/typed-decision-question.service';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { CapabilityCatalogItem } from '@/server/lilka/tools/domain/types/capability-catalog.types';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { filterToolRecord } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import { withCognitiveOperationEvents } from '@/server/shared/modules/ai/cognitive-operation-events';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import { resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { CognitiveFallbackTrigger, CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { AdvisorGenerationResult, DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { OperationalResultSchema } from '@/server/shared/types/operational-result';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../contracts/advisor-executor.contract';
import { AgentContract } from '../contracts/agent.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { ConversationProjectLookupContract } from '../contracts/conversation-project-lookup.contract';
import { ToolSetBuilderContract } from '../contracts/tool-set-builder.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import type {
  ClosedConversationExecutionSession,
  ClosedExecutionCheckpoint,
  StartConversationGenerationInput,
} from '../types/closed-conversation-execution.types';
import { AgentCapabilityResolverService } from './agent-capability-resolver.service';
import { projectOperationalCollection } from './operational-collection';

const ARGUMENT_SOURCES: ArgumentSource['kind'][] = [
  'constant',
  'schema_default',
  'authenticated_identity',
  'active_project',
  'workspace_context',
  'message_slot',
  'finite_choice',
  'prior_result',
  'user_input',
];
type EscalationOperation = NonNullable<NonNullable<CognitivePolicy['routes']['loop']>['escalateTo']>;
type ResolvedDecisionEngine = NonNullable<Awaited<ReturnType<DecisionModelRegistryService['resolveEngine']>>>;
type FallbackDecisionInput = {
  step: Parameters<ClosedExecutionInput['decide']>[0];
  decideClosed: ClosedExecutionInput['decide'];
  input: StartConversationGenerationInput;
  policy: CognitivePolicy;
  loop: NonNullable<CognitivePolicy['routes']['loop']>;
  agentId: UUID;
  effectivePolicyHash: string;
  invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  inspectRequest?: (request: DecisionRequest, codec: { wire: unknown; normalization: unknown } | undefined) => never;
};

/** Composition root for the closed runtime. All callbacks are created from live product services. */
@Injectable()
export class ClosedConversationSessionService {
  constructor(
    private readonly agents: AgentContract,
    private readonly toolSets: ToolSetBuilderContract,
    private readonly catalog: CapabilityCatalogService,
    private readonly engines: DecisionModelRegistryService,
    private readonly conversations: ConversationContract,
    private readonly messages: MessagesRepository,
    private readonly projects: ConversationProjectLookupContract,
    @Optional() private readonly generativeRouter?: CognitiveModelRouterService,
    @Optional() private readonly capabilityResolver?: AgentCapabilityResolverService,
    @Optional() private readonly advisorExecutor?: AdvisorExecutorContract,
    @Optional() private readonly userSettings?: UserSettingsContract,
  ) {}

  async effectivePolicyHash(agentId: UUID): Promise<string> {
    const agent = await this.agents.queryAgentById(agentId);
    return resolveEffectiveCognitivePolicy({
      agent: resolveCognitivePolicy(agent).policy,
    }).effectivePolicyHash;
  }

  async inspect(input: StartConversationGenerationInput) {
    let contract: unknown;
    let state: DecisionRequest['state'] | undefined;
    const captured = new Error('inspection_complete');
    const session = await this.create(input, undefined, (request, codec) => {
      state = request.state;
      contract = redactContract({
        providerNeutral: neutralRequest(request),
        ...codec,
      });
      throw captured;
    });
    if (!session) return null;
    const step = await session.execution.buildStep([]);
    const materialization = await Promise.all(
      step.proposals.map(async (proposal) => {
        const resolved = await session.execution.resolveArguments(proposal, []);
        return describeProposal(proposal, resolved);
      }),
    );
    try {
      await session.execution.decide({
        proposals: step.proposals,
        observations: [],
        signal: session.execution.signal,
      });
    } catch (error) {
      if (error !== captured) throw error;
    }
    return {
      contract,
      materialization,
      capabilitySetHash: step.capabilitySetHash,
      limits: session.execution.limits,
      completionProbabilityThreshold: 0.5,
      state,
    };
  }

  /** Read-only facts for any controller. No controller/model invocation is required to inspect a helper. */
  async inspectCapabilities(input: StartConversationGenerationInput) {
    const agent = await this.agents.queryAgentById(input.agentId);
    const policy = resolveCognitivePolicy(agent).policy;
    const projectId = scopedProjectId(input.projectId, agent.scopeProjectId);
    const [project, conversation] = await Promise.all([
      projectId ? this.projects.findById(projectId) : null,
      input.conversationId ? this.conversations.queryById(input.conversationId) : null,
    ]);
    const conversationId = conversation?.id ?? 'inspection';
    const workspaceCwd = selectWorkspaceCwd(conversation, project);
    const { catalog } = await this.authorizedCatalog(agent, policy, { projectId, agentId: input.agentId, conversationId, workspaceCwd });
    const state = new RuntimeStateBuilderService().build({
      agent,
      goal: input.userPrompt,
      projectId,
      conversationId,
      availableTools: catalog.map((item) => ({ name: item.name, description: item.description })),
      toolArgumentSchemas: Object.fromEntries(catalog.map((item) => [item.name, item.parametersSchema!])),
      toolPermissionCount: agent.toolCallPermissions?.length ?? 0,
      constraints: { allowSystem2: policy.controller !== 'closed', allowCompletion: false },
    });
    const step = await new CapabilityProposalBuilderService({ query: async () => catalog }).build(state);
    const materialization = step.proposals.map((proposal) => {
      const schema = catalog.find((item) => item.key === proposal.capability.id)!.parametersSchema!;
      const resolved = resolveProposalArguments(schema, proposal, { ...input, projectId, conversationId: conversationId as UUID }, workspaceCwd, [], {});
      return describeProposal(proposal, resolved);
    });
    return { state, materialization, capabilitySetHash: step.capabilitySetHash };
  }

  private async authorizedCatalog(agent: Awaited<ReturnType<AgentContract['queryAgentById']>>, frozenPolicy: CognitivePolicy, options: ToolSetBuildOptions) {
    const policy = resolveCognitivePolicy(agent).policy;
    const advisorTools = await this.buildAdvisorTools(agent, options);
    const liveTools = await withoutSystem2(() =>
      this.toolSets.buildToolSet(agent.toolCallPermissions ?? [], {
        ...options,
        cognitivePolicy: policy,
        toolUseMode: agent.toolUseMode,
        mcpUseMode: agent.mcpUseMode,
        skillUseMode: agent.skillUseMode,
      }),
    );
    Object.assign(liveTools, advisorTools);
    const tools = filterToolRecord(filterToolRecord(liveTools, frozenPolicy), policy);
    const items = await this.catalog.query({ agentId: agent.id, projectId: options.projectId });
    // Connected executors, not cached metadata, define the authorized capability set.
    const catalog = Object.entries(tools)
      .filter(([, tool]) => Boolean(tool.execute))
      .map(([name, tool]) => liveCatalogItem(name, tool, items));
    return { tools, catalog };
  }

  private async buildAdvisorTools(agent: Awaited<ReturnType<AgentContract['queryAgentById']>>, options: ToolSetBuildOptions): Promise<DomainToolSet> {
    if (agent.cognitivePolicy?.preset === ExecutionStrategy.SYSTEM_1_ONLY || !this.capabilityResolver || !this.advisorExecutor || !this.userSettings) return {};
    const capabilities = await this.capabilityResolver.resolve(agent.id, options.projectId as UUID | undefined);
    const grants = capabilities.toolPermissions.filter(
      (permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId && permission.advisorAgent,
    );
    const names = advisorToolNamesFor(grants.map((permission) => permission.advisorAgent!));
    const settings = await this.userSettings.getOrCreateDefault();
    const calls = new Map<string, number>();
    return Object.fromEntries(
      grants.flatMap((grant) => {
        const advisor = grant.advisorAgent!;
        const name = names.get(advisor.id);
        if (!name) return [];
        const policy = resolveAdvisorPolicy(grant.advisorPolicy);
        return [
          [
            name,
            {
              description: `Delegate the exact current request to ${advisor.name}. ${policy.purpose}`,
              inputSchema: {
                jsonSchema: {
                  type: 'object',
                  properties: {
                    question: {
                      type: 'string',
                      'x-argument-source': { kind: 'message_slot', slot: 'request', validator: 'tool-schema' },
                    },
                  },
                  required: ['question'],
                  additionalProperties: false,
                },
              },
              execute: async (args: { question?: string }, signal: AbortSignal) => {
                const live = await this.capabilityResolver!.resolve(agent.id, options.projectId as UUID | undefined);
                const stillGranted = live.toolPermissions.some(
                  (permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId === advisor.id,
                );
                if (!stillGranted) throw new Error('child_permission_revoked');
                const used = calls.get(advisor.id) ?? 0;
                if (used >= policy.limits.maxCalls) throw new Error('advisor_call_limit');
                calls.set(advisor.id, used + 1);
                return drainAdvisor(
                  this.advisorExecutor!.consultAdvisorStream({
                    callerAgent: agent,
                    advisorRef: { id: advisor.id },
                    question: args.question ?? '',
                    depth: 1,
                    userSettings: settings,
                    executionContext: { projectId: options.projectId, conversationId: options.conversationId },
                    abortSignal: signal,
                  }),
                );
              },
            },
          ],
        ];
      }),
    );
  }

  async create(
    input: StartConversationGenerationInput,
    checkpoint?: ClosedExecutionCheckpoint,
    inspectRequest?: (request: DecisionRequest, codec: { wire: unknown; normalization: unknown } | undefined) => never,
  ): Promise<ClosedConversationExecutionSession | null> {
    const agentSetup = await this.resolveClosedAgent(input.agentId);
    if (!agentSetup) return null;
    const { agent, policy, loop, effectivePolicyHash } = agentSetup;
    const { engine, configuredEngines } = await this.resolveDecisionEngines(loop);
    const planner = new TypedDecisionQuestionService();
    const capabilities = decisionProviderCapabilities(engine.adapter);
    if (!capabilities.questionKinds.includes('choice')) throw new BadRequestException('loop: decision_question_kind_unsupported:choice');
    const conversationSetup = await this.resolveConversationSetup(input, agent, Boolean(inspectRequest));
    const { conversation, projectId, workspaceCwd, startInput } = conversationSetup;
    const runtime = new ClosedSessionRuntime(
      {
        input,
        startInput,
        checkpoint,
        agent,
        policy,
        effectivePolicyHash,
        loop,
        configuredEngines,
        engine,
        planner,
        capabilities,
        projectId,
        conversationId: conversation.id as UUID,
        workspaceCwd,
        inspectRequest,
      },
      {
        refreshCatalog: async (options) => this.authorizedCatalog(await this.agents.queryAgentById(input.agentId), policy, options),
        decideWithFallback: (fallbackInput) => this.decideWithFallback(fallbackInput),
        persistResult: (result) =>
          this.persistResult(startInput, result, {
            kind: 'decision',
            provider: engine.backend ?? 'decision',
            model: engine.externalModelId,
            configuredEngineId: engine.ref.id,
          }),
      },
    );
    const session = runtime.build();
    if (!checkpoint && !inspectRequest)
      await this.messages.createUserConversationMessage(conversation.id as UUID, [{ type: 'text', text: input.userPrompt }], input.accountUserId);
    return session;
  }

  private async resolveClosedAgent(agentId: UUID) {
    const agent = await this.agents.queryAgentById(agentId);
    if (agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || agent.acpCommand) return null;
    const policy = resolveCognitivePolicy(agent).policy;
    if (policy.controller !== 'closed') return null;
    const loop = policy.routes.loop;
    if (!loop?.engines.length) throw new BadRequestException('loop: operation_disabled');
    if (loop.engines.some((ref) => ref.kind !== 'decision')) throw new BadRequestException('loop: generative_invocation_forbidden');
    return { agent, policy, loop, effectivePolicyHash: resolveEffectiveCognitivePolicy({ agent: policy }).effectivePolicyHash };
  }

  private async resolveDecisionEngines(loop: NonNullable<CognitivePolicy['routes']['loop']>) {
    const configuredEngines = await Promise.all(loop.engines.map((ref) => this.engines.resolveEngine(ref)));
    const engine = configuredEngines[0] ?? (loop.fallbackOn.includes('unsupported') ? configuredEngines.find(Boolean) : null);
    if (!engine) throw new BadRequestException('loop: decision_executor_unavailable');
    return { engine, configuredEngines };
  }

  private async resolveConversationSetup(
    input: StartConversationGenerationInput,
    agent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    inspecting: boolean,
  ) {
    const projectId = scopedProjectId(input.projectId, agent.scopeProjectId);
    const project = projectId ? await this.projects.findById(projectId) : null;
    const conversation = await this.resolveConversation(input, agent, projectId, project, inspecting);
    if (conversation.projectId && projectId && conversation.projectId !== projectId)
      throw new BadRequestException('Conversation does not belong to the requested project');
    return {
      conversation,
      projectId,
      workspaceCwd: selectWorkspaceCwd(conversation, project),
      startInput: { ...input, conversationId: conversation.id as UUID, projectId },
    };
  }

  private resolveConversation(
    input: StartConversationGenerationInput,
    agent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    projectId: UUID | undefined,
    project: ProjectEntity | null,
    inspecting: boolean,
  ) {
    if (inspecting) return { id: input.conversationId ?? 'inspection', projectId, workspaceSelection: project?.workspaceSelection };
    if (input.conversationId) return this.conversations.queryById(input.conversationId);
    return this.conversations.create({
      title: input.title ?? input.userPrompt.slice(0, 100),
      kind: input.kind ?? ConversationKind.AGENT,
      surface: input.surface,
      projectId,
      targetId: agent.id,
      targetName: agent.name,
    });
  }

  private async decideWithFallback(input: FallbackDecisionInput) {
    try {
      return await input.decideClosed(input.step);
    } catch (error) {
      const operation = input.loop.escalateTo;
      const trigger = fallbackTrigger(error);
      if (shouldAbstainOnLowConfidence(Boolean(input.inspectRequest), trigger, operation, input.loop.fallbackOn))
        return { action: 'abstain' as const, invocations: input.invocations };
      if (input.inspectRequest || !operation || !input.loop.fallbackOn.includes(trigger) || !this.generativeRouter) throw error;
      const live = resolveCognitivePolicy(await this.agents.queryAgentById(input.input.agentId)).policy;
      assertGenerationRouteAuthorized(input.policy, live, operation);
      return generateFallbackObservation(this.generativeRouter, operation, input);
    }
  }

  private async persistResult(
    input: StartConversationGenerationInput,
    result: ClosedExecutionResult,
    _engine: {
      kind: 'decision';
      provider: string;
      model?: string;
      configuredEngineId: string;
    },
  ): Promise<void> {
    const invokedEngine = result.trace.find((entry) => entry.kind === 'decision' && entry.engine)?.engine;
    const collections = operationalCollections(result.observations);
    const displayValue = (observation: ClosedObservation) => displayedObservationValue(observation, collections);
    const operationalResult = OperationalResultSchema.parse({
      version: 2,
      engine: operationalEngine(invokedEngine),
      durationMs: result.trace.reduce((sum, entry) => sum + entry.durationMs, 0),
      traceRefs: [],
      effectivePolicyHash: result.effectivePolicyHash,
      capabilitySetHash: result.capabilitySetHash,
      outcomes: [
        ...decisionOperationalOutcomes(result),
        ...effectOperationalOutcomes(result),
        ...observationOperationalOutcomes(result, displayValue),
        ...collections,
        conclusionOperationalOutcome(result, displayValue),
      ],
    });
    await this.messages.createAssistantConversationMessage(
      input.conversationId!,
      {
        text: JSON.stringify(operationalResult),
        streamParts: [{ type: 'closed-execution-result', result }],
        finishReason: result.stopReason,
      },
      input.accountUserId,
    );
  }
}

function operationalCollections(observations: ClosedObservation[]) {
  return observations.flatMap((observation) => {
    const collection = observation.ok ? projectOperationalCollection(observation.id, observation.value, observation.presentation) : null;
    return collection ? [collection] : [];
  });
}

function displayedObservationValue(observation: ClosedObservation, collections: ReturnType<typeof operationalCollections>) {
  const collection = collections.find((item) => item.sourceObservationId === observation.id);
  return collection && collection.presentation.kind !== 'raw' ? collection.rows : observation.value;
}

function operationalEngine(engine: ClosedExecutionResult['trace'][number]['engine']) {
  return engine
    ? { kind: 'decision' as const, provider: engine.provider, model: engine.model, configuredEngineId: engine.configuredEngineId }
    : { kind: 'decision' as const, provider: 'not_invoked' };
}

function decisionOperationalOutcomes(result: ClosedExecutionResult) {
  return result.trace
    .filter((entry) => entry.kind === 'decision' && entry.normalized)
    .map((entry) => ({
      kind: 'decision' as const,
      id: `decision:${entry.sequence}`,
      questionId: entry.questionId,
      questionKind: entry.questionKind,
      answer: entry.normalized,
      disposition: (entry.normalized as { disposition: string }).disposition,
      threshold: entry.threshold ?? 0,
      evidence: [],
    }));
}

function effectOperationalOutcomes(result: ClosedExecutionResult) {
  return result.trace
    .filter((entry) => entry.kind === 'effect' && entry.effectIdentity)
    .map((entry) => ({
      kind: 'tool_call' as const,
      id: `effect:${entry.sequence}`,
      proposalId: entry.effectIdentity!.proposalId,
      capabilityId: entry.effectIdentity!.capabilityId,
      effectFingerprint: entry.effectIdentity!.fingerprint,
      arguments: result.observations.find((observation) => observation.proposalId === entry.effectIdentity!.proposalId)?.arguments ?? {},
    }));
}

function observationOperationalOutcomes(result: ClosedExecutionResult, displayValue: (observation: ClosedObservation) => unknown) {
  return result.observations.map((observation) => ({
    kind: 'observation' as const,
    id: observation.id,
    proposalId: observation.proposalId,
    capability: observation.capability,
    arguments: Object.fromEntries(
      Object.entries(observation.resolvedArguments ?? {}).map(([name, argument]) => [
        name,
        {
          value: argument.value,
          source: argument.source,
          sourceId: argument.provenance.sourceId,
          evidence: argument.provenance.evidence,
          version: argument.provenance.version,
        },
      ]),
    ),
    result: displayValue(observation),
    evidence: observation.evidence.map((sourceId) => ({ sourceId })),
    ...(!observation.ok ? { error: { code: 'tool_failed' as const, message: observation.error, recoverable: true } } : {}),
  }));
}

function conclusionOperationalOutcome(result: ClosedExecutionResult, displayValue: (observation: ClosedObservation) => unknown) {
  const successful = result.observations.filter((observation) => observation.ok).map(displayValue);
  return {
    kind: 'conclusion' as const,
    id: 'conclusion',
    status: result.status === 'waiting_input' ? ('partial' as const) : result.status,
    stopReason: result.stopReason,
    failedOperation: result.failedOperation ?? (result.status !== 'completed' ? { operation: 'loop' as const } : undefined),
    ...(result.status !== 'completed' ? { partialResult: successful } : {}),
    result: successful,
    recoverableAction: { kind: recoverableActionKind(result) },
  };
}

function recoverableActionKind(result: ClosedExecutionResult): 'none' | 'resume' | 'retry' {
  if (result.status === 'completed' || result.stopReason === 'no_authorized_capabilities') return 'none';
  return result.status === 'waiting_input' ? 'resume' : 'retry';
}

type ClosedSessionRuntimeContext = {
  input: StartConversationGenerationInput;
  startInput: StartConversationGenerationInput;
  checkpoint?: ClosedExecutionCheckpoint;
  agent: Awaited<ReturnType<AgentContract['queryAgentById']>>;
  policy: CognitivePolicy;
  effectivePolicyHash: string;
  loop: NonNullable<CognitivePolicy['routes']['loop']>;
  configuredEngines: Array<ResolvedDecisionEngine | null>;
  engine: ResolvedDecisionEngine;
  planner: TypedDecisionQuestionService;
  capabilities: ReturnType<typeof decisionProviderCapabilities>;
  projectId?: UUID;
  conversationId: UUID;
  workspaceCwd?: string;
  inspectRequest?: FallbackDecisionInput['inspectRequest'];
};

type ClosedSessionRuntimeCallbacks = {
  refreshCatalog: (options: ToolSetBuildOptions) => Promise<{ tools: DomainToolSet; catalog: CapabilityCatalogItem[] }>;
  decideWithFallback: (input: FallbackDecisionInput) => ReturnType<ClosedExecutionInput['decide']>;
  persistResult: (result: ClosedExecutionResult) => Promise<void>;
};

class ClosedSessionRuntime {
  private tools: DomainToolSet = {};
  private catalog: CapabilityCatalogItem[] = [];
  private userValues: Record<string, unknown>;
  private readonly decisionState: { pendingProposalId?: string; contextTargetId?: string };
  private latestObservations: ClosedObservation[];
  private lastState!: DecisionRequest['state'];
  private invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>> = [];
  private readonly proposalBuilder = new CapabilityProposalBuilderService({ query: async () => this.catalog });
  private session!: ClosedConversationExecutionSession;

  constructor(
    private readonly context: ClosedSessionRuntimeContext,
    private readonly callbacks: ClosedSessionRuntimeCallbacks,
  ) {
    this.userValues = context.checkpoint?.values ?? {};
    this.decisionState = { pendingProposalId: context.checkpoint?.pendingProposalId };
    this.latestObservations = context.checkpoint?.observations ?? [];
  }

  build(): ClosedConversationExecutionSession {
    const execution = this.buildExecution();
    const decideClosed = execution.decide;
    execution.decide = (step) =>
      this.callbacks.decideWithFallback({
        step,
        decideClosed,
        input: this.context.input,
        policy: this.context.policy,
        loop: this.context.loop,
        agentId: this.context.agent.id,
        effectivePolicyHash: this.context.effectivePolicyHash,
        invocations: this.invocations,
        inspectRequest: this.context.inspectRequest,
      });
    this.session = {
      ownerId: this.context.input.accountUserId ?? this.context.agent.id,
      startInput: this.context.startInput,
      execution,
      resume: (values, saved) => this.resume(values, saved),
      persistResult: this.callbacks.persistResult,
    };
    return this.session;
  }

  private buildExecution(): ClosedExecutionInput {
    const guard = new CapabilityEffectGuardService({ resolve: (ref) => this.resolveGuard(ref) });
    return {
      runId: this.context.checkpoint?.runId ?? randomUUID(),
      effectivePolicyHash: this.context.effectivePolicyHash,
      signal: new AbortController().signal,
      allowsConfiguredGeneration: allowsGeneration(this.context.policy, this.context.loop),
      limits: { maxSteps: 16, maxEffects: 8, maxNoProgress: 0, timeoutMs: this.context.loop.timeoutMs },
      buildStep: (observations) => this.buildStep(observations),
      decide: (step) => this.decide(step),
      failedInvocationTrace: () => this.invocations,
      resolveArguments: (proposal, observations) => this.resolveArguments(proposal, observations),
      guardEffect: (args) => guard.check({ ...args, runId: this.session.execution.runId, allowedArgumentSources: ARGUMENT_SOURCES }),
      executeEffect: (effect) => this.executeEffect(effect),
    };
  }

  private async refresh(): Promise<void> {
    const refreshed = await this.callbacks.refreshCatalog({
      projectId: this.context.projectId,
      agentId: this.context.input.agentId,
      conversationId: this.context.conversationId,
      workspaceCwd: this.context.workspaceCwd,
      abortSignal: this.session.execution.signal,
      generationRunId: this.session.execution.runId,
    });
    this.tools = refreshed.tools;
    this.catalog = refreshed.catalog;
  }

  private snapshot(observations: ClosedObservation[]): DecisionRequest['state'] {
    return new RuntimeStateBuilderService().build({
      agent: this.context.agent,
      goal: this.context.input.userPrompt,
      availableTools: this.catalog.map((item) => ({ name: item.name, description: item.description })),
      toolArgumentSchemas: Object.fromEntries(this.catalog.map((item) => [item.name, item.parametersSchema!])),
      projectId: this.context.projectId,
      conversationId: this.context.conversationId,
      toolPermissionCount: this.context.agent.toolCallPermissions?.length ?? 0,
      observations,
      constraints: { allowSystem2: false, allowCompletion: observations.some((item) => item.ok) },
    });
  }

  private async buildStep(observations: ClosedObservation[]) {
    this.invocations = [];
    this.latestObservations = observations;
    await this.refresh();
    this.lastState = this.snapshot(observations);
    return this.proposalBuilder.build(this.lastState);
  }

  private decide(step: Parameters<ClosedExecutionInput['decide']>[0]) {
    this.invocations = [];
    const invokeEngine = (request: DecisionRequest, engine: ResolvedDecisionEngine) =>
      invokeDecisionEngine({
        inputRequest: request,
        engine,
        planner: this.context.planner,
        loop: this.context.loop,
        invocations: this.invocations,
        inspectRequest: this.context.inspectRequest,
      });
    const invoke = (request: DecisionRequest) =>
      invokeWithFallback({
        request,
        configuredEngines: this.context.configuredEngines,
        loop: this.context.loop,
        planner: this.context.planner,
        invocations: this.invocations,
        inspectRequest: this.context.inspectRequest,
        invokeEngine,
      });
    return decideClosedStep({
      ...step,
      decisionState: this.decisionState,
      capabilities: this.context.capabilities,
      planner: this.context.planner,
      invoke,
      lastState: this.lastState,
      engine: this.context.engine,
      loop: this.context.loop,
      invocations: this.invocations,
      catalog: this.catalog,
      userValues: this.userValues,
      input: this.context.input,
      projectId: this.context.projectId,
      workspaceCwd: this.context.workspaceCwd,
    });
  }

  private async resolveGuard(ref: CapabilityProposal['capability']) {
    await this.refresh();
    const set = await this.proposalBuilder.build(this.snapshot(this.latestObservations));
    const proposal = set.proposals.find((candidate) => candidate.capability.id === ref.id);
    const item = this.catalog.find((candidate) => candidate.key === ref.id);
    if (!proposal || !item) return null;
    return {
      id: ref.id,
      authorized: true,
      schemaHash: proposal.inputSchemaHash,
      inputSchema: item.parametersSchema!,
      effect: proposal.effect,
      requiresConfirmation: proposal.requiresConfirmation,
    };
  }

  private resolveArguments(proposal: CapabilityProposal, observations: ClosedObservation[]) {
    const schema = this.catalog.find((item) => item.key === proposal.capability.id)?.parametersSchema;
    if (!schema) throw new Error('capability_schema_missing');
    return Promise.resolve(resolveProposalArguments(schema, proposal, this.context.startInput, this.context.workspaceCwd, observations, this.userValues));
  }

  private async executeEffect(effect: Parameters<ClosedExecutionInput['executeEffect']>[0]) {
    const result = await executeClosedEffect(effect.proposal, effect.arguments, this.catalog, this.tools, this.session.execution.signal);
    if (result.executorInvoked) this.userValues = {};
    return result.observation;
  }

  private resume(values: Record<string, unknown>, saved: ClosedExecutionCheckpoint): ClosedExecutionInput {
    this.userValues = values;
    this.decisionState.pendingProposalId = saved.pendingProposalId;
    return {
      ...this.session.execution,
      initialState: {
        observations: saved.observations ?? [],
        completedEffectFingerprints: saved.completedEffectFingerprints,
        steps: saved.steps ?? 0,
        effects: saved.effects ?? 0,
        trace: saved.trace ?? [],
      },
    };
  }
}

function allowsGeneration(policy: CognitivePolicy, loop: NonNullable<CognitivePolicy['routes']['loop']>): boolean {
  return Boolean(loop.escalateTo && policy.routes[loop.escalateTo]?.engines.length);
}

function resolveProposalArguments(
  schema: ToolParametersSchema,
  proposal: CapabilityProposal,
  input: StartConversationGenerationInput,
  workspaceCwd: string | undefined,
  observations: ClosedObservation[],
  values: Record<string, unknown>,
) {
  const bindings: Record<string, ArgumentSource> = {};
  for (const [name, raw] of Object.entries(schema.properties ?? {})) {
    const property = raw as ToolParametersSchema;
    const binding = schemaBinding(name, property, values) ?? contextBinding(name, input, workspaceCwd) ?? observationBinding(name, observations);
    if (binding) bindings[name] = binding;
  }
  const resolved = new ClosedArgumentResolverService().resolve({
    schema,
    schemaVersion: proposal.inputSchemaHash,
    system1Only: true,
    bindings,
    context: {
      activeProject: { id: input.projectId },
      workspaceContext: { cwd: workspaceCwd },
      authenticatedIdentity: { id: input.accountUserId },
      messageSlots: {
        request: {
          value: input.userPrompt,
          evidence: `conversation:${input.conversationId}`,
        },
      },
      priorResults: Object.fromEntries(observations.map((observation) => [observation.id, observation.value])),
      userInput: values,
    },
  });
  if (resolved.errors.length) throw new BadRequestException(resolved.errors.map((error) => `${error.field}:${error.code}`).join(', '));
  const missing = resolved.inputRequests;
  return {
    arguments: resolved.resolvedArguments,
    requiredFields: (schema.required ?? []) as string[],
    ...(missing.length
      ? {
          missingInput: {
            requestId: randomUUID(),
            schema: {
              type: 'object',
              properties: Object.fromEntries(missing.map((field) => [field.name, field.schema])),
              required: missing.map((field) => field.name),
              additionalProperties: false,
            },
          },
        }
      : {}),
  };
}

function schemaBinding(name: string, property: ToolParametersSchema, values: Record<string, unknown>): ArgumentSource | undefined {
  if (Object.hasOwn(values, name)) return { kind: 'user_input', schema: property };
  if (property['x-argument-source']) return ArgumentSourceSchema.parse(property['x-argument-source']);
  if (property.const !== undefined) return { kind: 'constant', value: property.const };
  return property.default !== undefined ? { kind: 'schema_default' } : undefined;
}

function contextBinding(name: string, input: StartConversationGenerationInput, workspaceCwd: string | undefined): ArgumentSource | undefined {
  if (name === 'projectId' && input.projectId) return { kind: 'active_project', field: 'id' };
  if (name === 'cwd' && workspaceCwd) return { kind: 'workspace_context', field: 'cwd' };
  return name === 'accountUserId' && input.accountUserId ? { kind: 'authenticated_identity', claim: 'id' } : undefined;
}

function observationBinding(name: string, observations: ClosedObservation[]): ArgumentSource | undefined {
  const prior = observations.findLast((observation) => observationProvides(observation, name));
  if (prior) return { kind: 'prior_result', observationId: prior.id, jsonPath: `$.${name}` };
  return name === 'query' ? { kind: 'message_slot', slot: 'request', validator: 'tool-schema' } : undefined;
}

function observationProvides(observation: ClosedObservation, name: string): boolean {
  return Boolean(observation.ok && observation.value && typeof observation.value === 'object' && Object.hasOwn(observation.value, name));
}

function missingProposalFields(
  proposal: CapabilityProposal,
  catalog: CapabilityCatalogItem[],
  values: Record<string, unknown>,
  input: StartConversationGenerationInput,
  projectId: UUID | undefined,
  workspaceCwd: string | undefined,
  observations: ClosedObservation[],
): string[] {
  const schema = catalog.find((item) => item.key === proposal.capability.id)?.parametersSchema;
  const required = Array.isArray(schema?.required) ? (schema.required as string[]) : [];
  return required.filter(
    (name) => !argumentAvailable(name, schema?.properties?.[name] as ToolParametersSchema | undefined, values, input, projectId, workspaceCwd, observations),
  );
}

function argumentAvailable(
  name: string,
  property: ToolParametersSchema | undefined,
  values: Record<string, unknown>,
  input: StartConversationGenerationInput,
  projectId: UUID | undefined,
  workspaceCwd: string | undefined,
  observations: ClosedObservation[],
): boolean {
  if (Object.hasOwn(values, name) || property?.const !== undefined || property?.default !== undefined || name === 'query') return true;
  const contextual = contextualArgumentAvailable(name, projectId, workspaceCwd, input.accountUserId);
  if (contextual !== undefined) return contextual;
  return observations.some((observation) => observationProvides(observation, name));
}

function contextualArgumentAvailable(
  name: string,
  projectId: UUID | undefined,
  workspaceCwd: string | undefined,
  accountUserId: UUID | undefined,
): boolean | undefined {
  if (name === 'projectId') return Boolean(projectId);
  if (name === 'cwd') return Boolean(workspaceCwd);
  return name === 'accountUserId' ? Boolean(accountUserId) : undefined;
}

async function executeClosedEffect(
  proposal: CapabilityProposal,
  args: Parameters<ClosedExecutionInput['executeEffect']>[0]['arguments'],
  catalog: CapabilityCatalogItem[],
  tools: DomainToolSet,
  signal: AbortSignal,
) {
  const item = catalog.find((candidate) => candidate.key === proposal.capability.id);
  const tool = item ? tools[item.name] : undefined;
  if (!item || !tool?.execute) return { executorInvoked: false, observation: { ok: false as const, error: 'capability_executor_missing' } };
  try {
    const value = item.origin === 'advisor' ? await tool.execute(args, signal) : await withoutSystem2(() => tool.execute!(args, signal));
    return { executorInvoked: true, observation: effectObservation(proposal, item, value) };
  } catch (error) {
    return {
      executorInvoked: true,
      observation: { ok: false as const, error: error instanceof Error ? error.message : String(error), evidence: [proposal.capability.id] },
    };
  }
}

async function drainAdvisor(stream: AsyncGenerator<unknown, AdvisorGenerationResult, unknown>): Promise<AdvisorGenerationResult> {
  let next = await stream.next();
  while (!next.done) next = await stream.next();
  if (next.value.error) throw new Error(next.value.errorCode ?? next.value.error);
  return next.value;
}

function effectObservation(proposal: CapabilityProposal, item: CapabilityCatalogItem, value: unknown) {
  if (toolResultFailed(value)) return { ok: false as const, error: JSON.stringify(value), evidence: [proposal.capability.id] };
  return {
    ok: true as const,
    value,
    presentation: item.parametersSchema?.['x-result-presentation'],
    evidence: [proposal.capability.id],
  };
}

function toolResultFailed(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return 'error' in value || ('success' in value && value.success === false);
}

function shouldAbstainOnLowConfidence(
  inspecting: boolean,
  trigger: CognitiveFallbackTrigger,
  operation: EscalationOperation | undefined,
  fallbackOn: CognitiveFallbackTrigger[],
): boolean {
  return !inspecting && trigger === 'low_confidence' && (!operation || !fallbackOn.includes(trigger));
}

async function invokeDecisionEngine(input: {
  inputRequest: DecisionRequest;
  engine: ResolvedDecisionEngine;
  planner: TypedDecisionQuestionService;
  loop: NonNullable<CognitivePolicy['routes']['loop']>;
  invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  inspectRequest?: (request: DecisionRequest, codec: { wire: unknown; normalization: unknown } | undefined) => never;
}) {
  const request = {
    ...input.inputRequest,
    backendConfig: input.engine.backendConfig,
    externalModelId: input.engine.externalModelId,
    apiKey: input.engine.apiKey,
  };
  const codec = input.engine.adapter.inspectRequest?.(request);
  if (input.inspectRequest) input.inspectRequest(request, codec);
  const started = Date.now();
  try {
    const result = await input.engine.adapter.decide(request);
    const normalized = input.planner.normalizeBatch(request.space.questions, result.answers ?? [], normalizationOptions(input.loop));
    input.invocations.push(...normalized.map((answer) => successfulDecisionTrace(answer, input.engine, input.loop, request, codec, started)));
    return result;
  } catch (error) {
    input.invocations.push(
      ...request.space.questions.map((question) => failedDecisionTrace(question, input.engine, input.loop, request, codec, started, error)),
    );
    throw error;
  }
}

function normalizationOptions(loop: NonNullable<CognitivePolicy['routes']['loop']>) {
  return { threshold: loop.minConfidence ?? 0, lowConfidenceAction: 'abstain' as const };
}

function decisionEngineTrace(engine: ResolvedDecisionEngine) {
  return { kind: 'decision' as const, configuredEngineId: engine.ref.id, provider: engine.backend ?? 'decision', model: engine.externalModelId };
}

function failedDecisionTrace(
  question: DecisionRequest['space']['questions'][number],
  engine: ResolvedDecisionEngine,
  loop: NonNullable<CognitivePolicy['routes']['loop']>,
  request: DecisionRequest,
  codec: { wire: unknown; normalization: unknown } | undefined,
  started: number,
  error: unknown,
): Omit<ClosedExecutionTraceEntry, 'sequence'> {
  return {
    kind: 'decision',
    questionId: question.id,
    questionKind: question.kind,
    engine: decisionEngineTrace(engine),
    threshold: loop.minConfidence ?? 0,
    contract: redactContract({ providerNeutral: neutralRequest(request), ...codec }),
    durationMs: Date.now() - started,
    outcome: error instanceof Error ? error.message : 'decision_failed',
  };
}

function successfulDecisionTrace(
  answer: ReturnType<TypedDecisionQuestionService['normalizeBatch']>[number],
  engine: ResolvedDecisionEngine,
  loop: NonNullable<CognitivePolicy['routes']['loop']>,
  request: DecisionRequest,
  codec: { wire: unknown; normalization: unknown } | undefined,
  started: number,
): Omit<ClosedExecutionTraceEntry, 'sequence'> {
  return {
    kind: 'decision',
    questionId: answer.questionId,
    questionKind: answer.kind,
    engine: decisionEngineTrace(engine),
    confidence: answer.confidence,
    probability: decisionProbability(answer),
    threshold: loop.minConfidence ?? 0,
    ...(answer.questionId === 'goal_satisfied' ? { probabilityThreshold: 0.5 } : {}),
    normalized: answer,
    contract: redactContract({ providerNeutral: neutralRequest(request), ...codec }),
    durationMs: Date.now() - started,
    outcome: decisionOutcome(answer),
  };
}

function decisionProbability(answer: ReturnType<TypedDecisionQuestionService['normalizeBatch']>[number]): number | undefined {
  if (answer.kind === 'noul') return answer.probabilityTrue;
  return answer.kind === 'choice' ? answer.probabilities[answer.selectedId] : undefined;
}

function decisionOutcome(answer: ReturnType<TypedDecisionQuestionService['normalizeBatch']>[number]): string {
  if (answer.questionId === 'goal_satisfied' && answer.kind === 'noul' && answer.disposition === 'qualified' && answer.probabilityTrue >= 0.5) return 'done';
  return answer.disposition;
}

async function invokeWithFallback(input: {
  request: DecisionRequest;
  configuredEngines: Array<ResolvedDecisionEngine | null>;
  loop: NonNullable<CognitivePolicy['routes']['loop']>;
  planner: TypedDecisionQuestionService;
  invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  inspectRequest?: (request: DecisionRequest, codec: { wire: unknown; normalization: unknown } | undefined) => never;
  invokeEngine: (request: DecisionRequest, engine: ResolvedDecisionEngine) => Promise<Awaited<ReturnType<ResolvedDecisionEngine['adapter']['decide']>>>;
}) {
  let failure: unknown;
  for (const index of input.loop.engines.keys()) {
    try {
      return await invokeQualifiedEngine(input, index);
    } catch (error) {
      if (input.inspectRequest) throw error;
      failure = error;
      annotateFallback(input, index, error);
    }
  }
  throw failure;
}

async function invokeQualifiedEngine(input: Parameters<typeof invokeWithFallback>[0], index: number) {
  const selected = input.configuredEngines[index];
  if (!selected) throw unsupportedDecision('decision_executor_unavailable');
  if (input.request.space.questions.some((question) => !decisionProviderCapabilities(selected.adapter).questionKinds.includes(question.kind)))
    throw unsupportedDecision('decision_question_kind_unsupported');
  const result = await input.invokeEngine(input.request, selected);
  const answers = input.planner.normalizeBatch(input.request.space.questions, result.answers ?? [], normalizationOptions(input.loop));
  if (answers.some((answer) => answer.disposition !== 'qualified')) throw Object.assign(new Error('decision_low_confidence'), { code: 'low_confidence' });
  return result;
}

function unsupportedDecision(message: string): Error {
  return Object.assign(new Error(message), { code: 'COGNITIVE_OPERATION_UNSUPPORTED' });
}

function annotateFallback(input: Parameters<typeof invokeWithFallback>[0], index: number, error: unknown): void {
  const trigger = fallbackTrigger(error);
  if (!input.loop.fallbackOn.includes(trigger)) throw error;
  const last = input.invocations.at(-1);
  if (last) last.fallback = nextFallback(input.loop, index, trigger);
}

function nextFallback(loop: NonNullable<CognitivePolicy['routes']['loop']>, index: number, trigger: CognitiveFallbackTrigger): string | undefined {
  const next = loop.engines[index + 1];
  if (next) return `${trigger}:decision:${next.id}`;
  return loop.escalateTo ? `${trigger}:${loop.escalateTo}` : undefined;
}

type ClosedDecisionContext = Parameters<ClosedExecutionInput['decide']>[0] & {
  decisionState: { pendingProposalId?: string; contextTargetId?: string };
  capabilities: ReturnType<typeof decisionProviderCapabilities>;
  planner: TypedDecisionQuestionService;
  invoke: (request: DecisionRequest) => Promise<Awaited<ReturnType<ResolvedDecisionEngine['adapter']['decide']>>>;
  lastState: DecisionRequest['state'];
  engine: ResolvedDecisionEngine;
  loop: NonNullable<CognitivePolicy['routes']['loop']>;
  invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  catalog: CapabilityCatalogItem[];
  userValues: Record<string, unknown>;
  input: StartConversationGenerationInput;
  projectId: UUID | undefined;
  workspaceCwd: string | undefined;
};

async function decideClosedStep(context: ClosedDecisionContext) {
  const pending = takePendingProposal(context.decisionState);
  if (pending) return { action: 'execute' as const, proposalId: pending };
  if (!context.proposals.length) return { action: 'abstain' as const };
  clearResolvedContextTarget(context);
  const completion = await tryCompletionDecision(context);
  return completion ?? selectNextDecision(context);
}

function takePendingProposal(state: ClosedDecisionContext['decisionState']): string | undefined {
  const pending = state.pendingProposalId;
  state.pendingProposalId = undefined;
  return pending;
}

function clearResolvedContextTarget(context: ClosedDecisionContext): void {
  const target = context.decisionState.contextTargetId;
  if (target && context.observations.some((observation) => observation.ok && observation.proposalId === target))
    context.decisionState.contextTargetId = undefined;
}

async function tryCompletionDecision(context: ClosedDecisionContext) {
  if (
    context.decisionState.contextTargetId ||
    !context.observations.some((observation) => observation.ok) ||
    !context.capabilities.questionKinds.includes('noul')
  )
    return undefined;
  const questions = context.planner.planBatch(
    [
      {
        need: 'proposition',
        id: 'goal_satisfied',
        instruction: 'Evaluate task completion from actual observed results.',
        proposition: 'The observed results contain the information requested by the user. The task is complete.',
        criteria: {
          false: 'Missing requested data; a helper identity alone does not complete a data request.',
          true: 'The requested data has been retrieved successfully.',
        },
      },
    ],
    context.capabilities,
  );
  const result = await context.invoke(decisionRequest(context, questions));
  const answer = context.planner.normalizeBatch(questions, result.answers ?? [], normalizationOptions(context.loop))[0]!;
  if (answer.kind !== 'noul' || answer.disposition !== 'qualified' || answer.probabilityTrue < 0.5) return undefined;
  return {
    action: 'done' as const,
    invocations: context.invocations,
    decision: answer,
    trace: { questionKind: 'noul' as const, probability: answer.probabilityTrue, confidence: answer.confidence },
  };
}

async function selectNextDecision(context: ClosedDecisionContext) {
  const questions = context.planner.planBatch([nextActionQuestion(context)], context.capabilities);
  const result = await context.invoke(decisionRequest(context, questions));
  let answer = context.planner.normalizeBatch(questions, result.answers ?? [], normalizationOptions(context.loop))[0]!;
  if (answer.kind !== 'choice' || answer.disposition !== 'qualified')
    return { action: 'abstain' as const, invocations: context.invocations, trace: { questionKind: answer.kind, confidence: answer.confidence } };
  answer = await selectContextHelper(context, answer);
  return finalChoiceDecision(answer, context.invocations);
}

function nextActionQuestion(context: ClosedDecisionContext) {
  return {
    need: 'selection' as const,
    id: 'next_action',
    instruction: `User request: ${context.input.userPrompt}\nSelect the authorized action that advances this request. Observed results: ${JSON.stringify(context.lastState.artifacts ?? [])}\nChoose a helper when its output is needed before the requested action. DONE only when the requested data is present in observations; identity alone is not the requested data. ABSTAIN when no available action can help.`,
    candidates: [
      ...availableProposalCandidates(context),
      ...completionCandidate(context.observations),
      { id: 'ABSTAIN', label: 'No authorized action can satisfy the goal.', kind: 'control' },
    ],
  };
}

function availableProposalCandidates(context: ClosedDecisionContext) {
  return context.proposals
    .filter((proposal) => !alreadyObserved(proposal, context.observations))
    .map((proposal) => ({ id: proposal.id, label: proposal.description, kind: 'capability' }));
}

function completionCandidate(observations: ClosedObservation[]) {
  return observations.some((item) => item.ok)
    ? [{ id: 'DONE', label: 'The goal is satisfied by the observations. Return the useful result.', kind: 'control' }]
    : [];
}

function alreadyObserved(proposal: CapabilityProposal, observations: ClosedObservation[]): boolean {
  return observations.some((observation) => observation.ok && observation.proposalId === proposal.id);
}

function decisionRequest(context: ClosedDecisionContext, questions: DecisionRequest['space']['questions']): DecisionRequest {
  return {
    domain: 'tool_routing',
    state: context.lastState,
    space: { domain: 'tool_routing', candidateSetVersion: context.lastState.stateVersion, questions },
    backendConfig: context.engine.backendConfig,
    externalModelId: context.engine.externalModelId,
    apiKey: context.engine.apiKey,
    timeoutMs: context.loop.timeoutMs,
    abortSignal: context.signal,
  };
}

async function selectContextHelper(context: ClosedDecisionContext, answer: ReturnType<TypedDecisionQuestionService['normalizeBatch']>[number]) {
  if (answer.kind !== 'choice') return answer;
  const selected = context.proposals.find((proposal) => proposal.id === answer.selectedId);
  if (!selected) return answer;
  const missing = proposalMissingFields(context, selected);
  const helpers = missing.length
    ? context.proposals.filter(
        (proposal) => proposal.id !== selected.id && !proposalMissingFields(context, proposal).length && !alreadyObserved(proposal, context.observations),
      )
    : [];
  if (!helpers.length) return answer;
  const questions = context.planner.planBatch([helperQuestion(selected, missing, helpers)], context.capabilities);
  const result = await context.invoke(decisionRequest(context, questions));
  const helper = context.planner.normalizeBatch(questions, result.answers ?? [], normalizationOptions(context.loop))[0]!;
  if (helper.kind === 'choice' && helper.disposition === 'qualified' && helper.selectedId !== 'ASK_USER') {
    context.decisionState.contextTargetId = selected.id;
    return helper;
  }
  return answer;
}

function proposalMissingFields(context: ClosedDecisionContext, proposal: CapabilityProposal): string[] {
  return missingProposalFields(proposal, context.catalog, context.userValues, context.input, context.projectId, context.workspaceCwd, context.observations);
}

function helperQuestion(selected: CapabilityProposal, missing: string[], helpers: CapabilityProposal[]) {
  return {
    need: 'selection' as const,
    id: 'resolve_context',
    instruction: `Which tool provides ${missing.join(', ')} needed by ${selected.description}? Choose ASK_USER if none provides it.`,
    candidates: [
      ...helpers.map((proposal) => ({ id: proposal.id, label: proposal.description, kind: 'capability' })),
      { id: 'ASK_USER', label: 'No tool provides the missing information. Ask the user.', kind: 'control' },
    ],
  };
}

function finalChoiceDecision(
  answer: ReturnType<TypedDecisionQuestionService['normalizeBatch']>[number],
  invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>,
) {
  if (answer.kind !== 'choice') return { action: 'abstain' as const };
  const action = answer.selectedId === 'DONE' ? ('done' as const) : answer.selectedId === 'ABSTAIN' ? ('abstain' as const) : ('execute' as const);
  return {
    invocations,
    action,
    proposalId: answer.selectedId,
    decision: answer,
    trace: { questionKind: 'choice' as const, confidence: answer.confidence, probability: answer.probabilities[answer.selectedId] },
  };
}

function assertGenerationRouteAuthorized(policy: CognitivePolicy, live: CognitivePolicy, operation: EscalationOperation): void {
  const route = policy.routes[operation];
  if (!route?.engines.length || route.engines.some((ref) => routeEngineRevoked(ref, live, operation))) throw new Error('generation_route_revoked');
}

function routeEngineRevoked(
  ref: NonNullable<CognitivePolicy['routes']['loop']>['engines'][number],
  live: CognitivePolicy,
  operation: EscalationOperation,
): boolean {
  const allowed = live.routes[operation]?.engines.some((candidate) => candidate.kind === ref.kind && candidate.id === ref.id);
  const denied = live.deniedEngines.some((candidate) => candidate.kind === ref.kind && candidate.id === ref.id);
  return !allowed || denied;
}

async function generateFallbackObservation(
  router: CognitiveModelRouterService,
  operation: EscalationOperation,
  input: {
    step: Parameters<ClosedExecutionInput['decide']>[0];
    input: StartConversationGenerationInput;
    policy: CognitivePolicy;
    agentId: UUID;
    effectivePolicyHash: string;
    invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  },
) {
  const started = Date.now();
  let calls = 0;
  const response = await withCognitiveOperationEvents(
    { agentId: input.agentId },
    (event) => {
      if (event.payload.operation !== operation || event.payload.engine?.kind !== 'model') return;
      if (event.payload.outcome === 'requested') calls++;
      input.invocations.push(generationInvocation(event.payload.engine.id, event.payload.reason, event.payload.outcome, started));
    },
    () => router.createModel(input.policy, operation, {}).doGenerate(generationRequest(input.input.userPrompt, input.step)),
  );
  const text = response.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('');
  return fallbackObservation(operation, input, text, calls);
}

function generationInvocation(
  configuredEngineId: string,
  fallback: string | undefined,
  outcome: string,
  started: number,
): Omit<ClosedExecutionTraceEntry, 'sequence'> {
  return { kind: 'generation', engine: { kind: 'model', configuredEngineId, provider: 'configured' }, fallback, durationMs: Date.now() - started, outcome };
}

function generationRequest(userPrompt: string, step: Parameters<ClosedExecutionInput['decide']>[0]) {
  return {
    abortSignal: step.signal,
    prompt: [
      {
        role: 'user' as const,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              request: userPrompt,
              observations: step.observations,
              instruction: 'Perform the configured operation using the supplied evidence. Do not claim external actions that are absent from observations.',
            }),
          },
        ],
      },
    ],
  };
}

function fallbackObservation(
  operation: string,
  input: {
    step: Parameters<ClosedExecutionInput['decide']>[0];
    input: StartConversationGenerationInput;
    effectivePolicyHash: string;
    invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  },
  text: string,
  calls: number,
) {
  return {
    action: 'observe' as const,
    generativeInvocations: calls || 1,
    invocations: input.invocations,
    observation: {
      id: `observation:${input.step.observations.length + 1}`,
      proposalId: `operation:${operation}`,
      capability: { kind: 'tool' as const, id: `operation:${operation}`, transport: 'configured-model' },
      arguments: { request: input.input.userPrompt },
      ok: true,
      value: { text },
      evidence: [`policy:${input.effectivePolicyHash}:${operation}`],
    },
  };
}

function valueOr<T>(value: T | null | undefined, fallback: T): T {
  return value == null ? fallback : value;
}

function scopedProjectId(requested: UUID | undefined, scoped: UUID | null | undefined): UUID | undefined {
  const selected = requested ?? scoped ?? undefined;
  if (scoped && selected !== scoped) throw new BadRequestException('Agent does not belong to the requested project');
  return selected;
}

function selectWorkspaceCwd(
  conversation: { workspaceSelection?: Awaited<ReturnType<ConversationContract['queryById']>>['workspaceSelection'] } | null,
  project: ProjectEntity | null,
): string | undefined {
  return (
    conversation?.workspaceSelection?.members[0]?.worktreePath ?? project?.workspaceSelection?.members[0]?.worktreePath ?? project?.localFolderPath ?? undefined
  );
}

function liveCatalogItem(name: string, tool: DomainToolSet[string], items: CapabilityCatalogItem[]): CapabilityCatalogItem {
  const declared = items.find((item) => matchesRuntimeTool(item, name));
  return {
    ...declared,
    key: valueOr(declared?.key, `runtime:${name}`),
    name,
    description: valueOr(tool.description, valueOr(declared?.description, name)),
    parametersSchema: toolSchema(tool),
    effective: true,
    origin: valueOr(declared?.origin, 'registry'),
    kind: valueOr(declared?.kind, 'tool'),
    group: valueOr(declared?.group, { key: 'runtime', name: 'Runtime' }),
    owner: valueOr(declared?.owner, { type: 'runtime' }),
    scopes: valueOr(declared?.scopes, ['agent']),
    selectable: false,
    selected: true,
    automatic: false,
    availability: 'available',
    reasonCode: 'LIVE_EXECUTOR_AUTHORIZED',
    reason: 'Authorized by the current tool set',
  } as CapabilityCatalogItem;
}

function matchesRuntimeTool(item: CapabilityCatalogItem, name: string): boolean {
  if (item.name === name || item.runtimeName === name) return true;
  return item.origin === 'mcp' && name.endsWith(`_${item.name}`);
}

function describeProposal(proposal: CapabilityProposal, resolved: Awaited<ReturnType<ClosedExecutionInput['resolveArguments']>>) {
  return {
    proposalId: proposal.id,
    capability: proposal.capability,
    schemaHash: proposal.inputSchemaHash,
    requiredInput: Object.keys((resolved.missingInput?.schema.properties ?? {}) as object),
    requiredFields: (resolved.requiredFields ?? []).map((name) => ({
      name,
      status: resolved.arguments[name] ? 'resolved' : 'input_required',
      source: resolved.arguments[name]?.source ?? 'user_input',
      ...(!resolved.arguments[name] ? { code: 'required_argument_unresolved' } : {}),
    })),
    arguments: redactContract(resolved.arguments),
    effect: proposal.effect,
    requiresConfirmation: proposal.requiresConfirmation,
  };
}

function fallbackTrigger(error: unknown): CognitiveFallbackTrigger {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (error instanceof Error && /^decision_(answer|choice|score|noul|distribution|confidence)_/.test(error.message)) return 'invalid_decision';
  return code === 'low_confidence' || code === 'invalid_decision' || code === 'stale' ? code : cognitiveFallbackTrigger(error);
}

function redactContract<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, item) => (/api[-_]?key|authorization|secret|token|password/i.test(key) ? '<redacted>' : item)));
}

function neutralRequest(request: DecisionRequest) {
  return {
    domain: request.domain,
    state: request.state,
    space: request.space,
    externalModelId: request.externalModelId,
    timeoutMs: request.timeoutMs,
  };
}

function toolSchema(tool: DomainToolSet[string]): ToolParametersSchema {
  const schema = tool.inputSchema as { jsonSchema?: ToolParametersSchema };
  return schema?.jsonSchema ?? (tool.inputSchema as ToolParametersSchema);
}
