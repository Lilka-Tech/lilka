import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
import type { CapabilityCatalogItem } from '@/server/lilka/tools/domain/types/capability-catalog.types';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { filterToolRecord } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import { withCognitiveOperationEvents } from '@/server/shared/modules/ai/cognitive-operation-events';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CognitiveFallbackTrigger, CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { OperationalResultSchema } from '@/server/shared/types/operational-result';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../contracts/agent.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { ToolSetBuilderContract } from '../contracts/tool-set-builder.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import type { ClosedExecutionCheckpoint } from './closed-execution-checkpoint.service';
import type { ClosedConversationExecutionSession, StartConversationGenerationInput } from './conversation-generation-run.service';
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
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @Optional() private readonly generativeRouter?: CognitiveModelRouterService,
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
    const projectId = input.projectId ?? agent.scopeProjectId ?? undefined;
    if (agent.scopeProjectId && projectId !== agent.scopeProjectId) throw new BadRequestException('Agent does not belong to the requested project');
    const project = projectId ? await this.projects.findOne({ where: { id: projectId } }) : null;
    const conversation = input.conversationId ? await this.conversations.queryById(input.conversationId) : null;
    const conversationId = conversation?.id ?? 'inspection';
    const workspaceCwd =
      conversation?.workspaceSelection?.members[0]?.worktreePath ??
      project?.workspaceSelection?.members[0]?.worktreePath ??
      project?.localFolderPath ??
      undefined;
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
    const liveTools = await withoutSystem2(() =>
      this.toolSets.buildToolSet(agent.toolCallPermissions ?? [], {
        ...options,
        cognitivePolicy: policy,
        toolUseMode: agent.toolUseMode,
        mcpUseMode: agent.mcpUseMode,
        skillUseMode: agent.skillUseMode,
      }),
    );
    const tools = filterToolRecord(filterToolRecord(liveTools, frozenPolicy), policy);
    const items = await this.catalog.query({ agentId: agent.id, projectId: options.projectId });
    // Connected executors, not cached metadata, define the authorized capability set.
    const catalog = Object.entries(tools)
      .filter(([, tool]) => Boolean(tool.execute))
      .map(([name, tool]) => {
        const declared = items.find((item) => item.name === name || item.runtimeName === name || (item.origin === 'mcp' && name.endsWith(`_${item.name}`)));
        return {
          ...declared,
          key: declared?.key ?? `runtime:${name}`,
          name,
          description: tool.description ?? declared?.description ?? name,
          parametersSchema: toolSchema(tool),
          effective: true,
          origin: declared?.origin ?? 'registry',
          kind: declared?.kind ?? 'tool',
          group: declared?.group ?? { key: 'runtime', name: 'Runtime' },
          owner: declared?.owner ?? { type: 'runtime' },
          scopes: declared?.scopes ?? ['agent'],
          selectable: false,
          selected: true,
          automatic: false,
          availability: 'available',
          reasonCode: 'LIVE_EXECUTOR_AUTHORIZED',
          reason: 'Authorized by the current tool set',
        } as CapabilityCatalogItem;
      });
    return { tools, catalog };
  }

  async create(
    input: StartConversationGenerationInput,
    checkpoint?: ClosedExecutionCheckpoint,
    inspectRequest?: (request: DecisionRequest, codec: { wire: unknown; normalization: unknown } | undefined) => never,
  ): Promise<ClosedConversationExecutionSession | null> {
    const agent = await this.agents.queryAgentById(input.agentId);
    if (agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || agent.acpCommand) return null;
    const policy = resolveCognitivePolicy(agent).policy;
    if (policy.controller !== 'closed') return null;
    const effective = resolveEffectiveCognitivePolicy({ agent: policy });
    const loop = policy.routes.loop;
    if (!loop?.engines.length) throw new BadRequestException('loop: operation_disabled');
    if (loop.engines.some((ref) => ref.kind !== 'decision')) throw new BadRequestException('loop: generative_invocation_forbidden');
    const configuredEngines = await Promise.all(loop.engines.map((ref) => this.engines.resolveEngine(ref)));
    const engine = configuredEngines[0] ?? (loop.fallbackOn.includes('unsupported') ? configuredEngines.find(Boolean) : null);
    if (!engine) throw new BadRequestException('loop: decision_executor_unavailable');
    const planner = new TypedDecisionQuestionService();
    const capabilities = decisionProviderCapabilities(engine.adapter);
    if (!capabilities.questionKinds.includes('choice')) throw new BadRequestException('loop: decision_question_kind_unsupported:choice');
    const projectId = input.projectId ?? agent.scopeProjectId ?? undefined;
    if (agent.scopeProjectId && projectId !== agent.scopeProjectId) throw new BadRequestException('Agent does not belong to the requested project');
    const project = projectId ? await this.projects.findOne({ where: { id: projectId } }) : null;
    const conversation = inspectRequest
      ? {
          id: input.conversationId ?? 'inspection',
          projectId,
          workspaceSelection: project?.workspaceSelection,
        }
      : input.conversationId
        ? await this.conversations.queryById(input.conversationId)
        : await this.conversations.create({
            title: input.title ?? input.userPrompt.slice(0, 100),
            kind: input.kind ?? ConversationKind.AGENT,
            surface: input.surface,
            projectId,
            targetId: agent.id,
            targetName: agent.name,
          });
    if (conversation.projectId && projectId && conversation.projectId !== projectId)
      throw new BadRequestException('Conversation does not belong to the requested project');
    const startInput = {
      ...input,
      conversationId: conversation.id as UUID,
      projectId,
    };
    const workspaceCwd =
      conversation.workspaceSelection?.members[0]?.worktreePath ??
      project?.workspaceSelection?.members[0]?.worktreePath ??
      project?.localFolderPath ??
      undefined;
    let tools: DomainToolSet = {};
    let catalog: CapabilityCatalogItem[] = [];
    let userValues = checkpoint?.values ?? {};
    let pendingProposalId = checkpoint?.pendingProposalId;
    let contextTargetId: string | undefined;
    let latestObservations: ClosedObservation[] = checkpoint?.observations ?? [];
    let lastState: ReturnType<RuntimeStateBuilderService['build']>;
    let invocations: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>> = [];
    const invokeEngine = async (inputRequest: DecisionRequest, engine: NonNullable<Awaited<ReturnType<DecisionModelRegistryService['resolveEngine']>>>) => {
      const request = {
        ...inputRequest,
        backendConfig: engine.backendConfig,
        externalModelId: engine.externalModelId,
        apiKey: engine.apiKey,
      };
      const codec = engine.adapter.inspectRequest?.(request);
      if (inspectRequest) inspectRequest(request, codec);
      const started = Date.now();
      const result = await engine.adapter
        .decide(request)
        .then((result) => {
          planner.normalizeBatch(request.space.questions, result.answers ?? [], {
            threshold: loop.minConfidence ?? 0,
            lowConfidenceAction: 'abstain',
          });
          return result;
        })
        .catch((error) => {
          for (const question of request.space.questions)
            invocations.push({
              kind: 'decision',
              questionId: question.id,
              questionKind: question.kind,
              engine: {
                kind: 'decision',
                configuredEngineId: engine.ref.id,
                provider: engine.backend ?? 'decision',
                model: engine.externalModelId,
              },
              threshold: loop.minConfidence ?? 0,
              contract: redactContract({
                providerNeutral: neutralRequest(request),
                ...codec,
              }),
              durationMs: Date.now() - started,
              outcome: error instanceof Error ? error.message : 'decision_failed',
            });
          throw error;
        });
      const normalized = planner.normalizeBatch(request.space.questions, result.answers ?? [], {
        threshold: loop.minConfidence ?? 0,
        lowConfidenceAction: 'abstain',
      });
      for (const answer of normalized)
        invocations.push({
          kind: 'decision',
          questionId: answer.questionId,
          questionKind: answer.kind,
          engine: {
            kind: 'decision',
            configuredEngineId: engine.ref.id,
            provider: engine.backend ?? 'decision',
            model: engine.externalModelId,
          },
          confidence: answer.confidence,
          probability: answer.kind === 'noul' ? answer.probabilityTrue : answer.kind === 'choice' ? answer.probabilities[answer.selectedId] : undefined,
          threshold: loop.minConfidence ?? 0,
          ...(answer.questionId === 'goal_satisfied' ? { probabilityThreshold: 0.5 } : {}),
          normalized: answer,
          contract: redactContract({
            providerNeutral: neutralRequest(request),
            ...codec,
          }),
          durationMs: Date.now() - started,
          outcome:
            answer.questionId === 'goal_satisfied' && answer.kind === 'noul' && answer.disposition === 'qualified' && answer.probabilityTrue >= 0.5
              ? 'done'
              : answer.disposition,
        });
      return result;
    };
    const invoke = async (request: DecisionRequest) => {
      let failure: unknown;
      for (const index of loop.engines.keys()) {
        try {
          const selected = configuredEngines[index];
          if (!selected)
            throw Object.assign(new Error('decision_executor_unavailable'), {
              code: 'COGNITIVE_OPERATION_UNSUPPORTED',
            });
          if (request.space.questions.some((question) => !decisionProviderCapabilities(selected.adapter).questionKinds.includes(question.kind)))
            throw Object.assign(new Error('decision_question_kind_unsupported'), { code: 'COGNITIVE_OPERATION_UNSUPPORTED' });
          const result = await invokeEngine(request, selected);
          const answers = planner.normalizeBatch(request.space.questions, result.answers ?? [], {
            threshold: loop.minConfidence ?? 0,
            lowConfidenceAction: 'abstain',
          });
          if (answers.some((answer) => answer.disposition !== 'qualified'))
            throw Object.assign(new Error('decision_low_confidence'), {
              code: 'low_confidence',
            });
          return result;
        } catch (error) {
          // Inspection deliberately stops before transport; never consume that sentinel as a fallback.
          if (inspectRequest) throw error;
          failure = error;
          const trigger = fallbackTrigger(error);
          if (!loop.fallbackOn.includes(trigger)) throw error;
          const last = invocations.at(-1);
          if (last)
            last.fallback =
              index + 1 < loop.engines.length
                ? `${trigger}:decision:${loop.engines[index + 1]!.id}`
                : loop.escalateTo
                  ? `${trigger}:${loop.escalateTo}`
                  : undefined;
        }
      }
      throw failure;
    };
    const stateBuilder = new RuntimeStateBuilderService();
    const proposalBuilder = new CapabilityProposalBuilderService({
      query: async () => catalog,
    });
    const refresh = async () => {
      const liveAgent = await this.agents.queryAgentById(input.agentId);
      ({ tools, catalog } = await this.authorizedCatalog(liveAgent, policy, {
        projectId,
        agentId: input.agentId,
        conversationId: conversation.id,
        workspaceCwd,
        abortSignal: session.execution.signal,
        generationRunId: session.execution.runId,
      }));
    };
    const snapshot = (observations: ClosedObservation[]) =>
      stateBuilder.build({
        agent,
        goal: input.userPrompt,
        availableTools: catalog.map((item) => ({
          name: item.name,
          description: item.description,
        })),
        toolArgumentSchemas: Object.fromEntries(catalog.map((item) => [item.name, item.parametersSchema!])),
        projectId,
        conversationId: conversation.id,
        toolPermissionCount: agent.toolCallPermissions?.length ?? 0,
        observations,
        constraints: {
          allowSystem2: false,
          allowCompletion: observations.some((item) => item.ok),
        },
      });
    const guard = new CapabilityEffectGuardService({
      resolve: async (ref) => {
        await refresh();
        const set = await proposalBuilder.build(snapshot(latestObservations));
        const proposal = set.proposals.find((candidate) => candidate.capability.id === ref.id);
        const item = catalog.find((candidate) => candidate.key === ref.id);
        return proposal && item
          ? {
              id: ref.id,
              authorized: true,
              schemaHash: proposal.inputSchemaHash,
              inputSchema: item.parametersSchema!,
              effect: proposal.effect,
              requiresConfirmation: proposal.requiresConfirmation,
            }
          : null;
      },
    });
    const execution: ClosedExecutionInput = {
      runId: checkpoint?.runId ?? randomUUID(),
      effectivePolicyHash: effective.effectivePolicyHash,
      signal: new AbortController().signal,
      allowsConfiguredGeneration: Boolean(loop.escalateTo && policy.routes[loop.escalateTo]?.engines.length),
      limits: {
        maxSteps: 16,
        maxEffects: 8,
        maxNoProgress: 0,
        timeoutMs: loop.timeoutMs,
      },
      buildStep: async (observations) => {
        invocations = [];
        latestObservations = observations;
        await refresh();
        lastState = snapshot(observations);
        return proposalBuilder.build(lastState);
      },
      decide: async ({ proposals, observations, signal }) => {
        invocations = [];
        // A validated input resumes the exact pending proposal; it cannot select a different effect.
        if (pendingProposalId) {
          const id = pendingProposalId;
          pendingProposalId = undefined;
          return { action: 'execute', proposalId: id };
        }
        if (!proposals.length) return { action: 'abstain' };
        if (contextTargetId && observations.some((observation) => observation.ok && observation.proposalId === contextTargetId)) contextTargetId = undefined;
        if (!contextTargetId && observations.some((observation) => observation.ok) && capabilities.questionKinds.includes('noul')) {
          const completionQuestions = planner.planBatch(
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
            capabilities,
          );
          const completionResult = await invoke({
            domain: 'tool_routing',
            state: lastState,
            space: {
              domain: 'tool_routing',
              candidateSetVersion: lastState.stateVersion,
              questions: completionQuestions,
            },
            backendConfig: engine.backendConfig,
            externalModelId: engine.externalModelId,
            apiKey: engine.apiKey,
            timeoutMs: loop.timeoutMs,
            abortSignal: signal,
          });
          const completion = planner.normalizeBatch(completionQuestions, completionResult.answers ?? [], {
            threshold: loop.minConfidence ?? 0,
            lowConfidenceAction: 'abstain',
          })[0]!;
          if (completion.kind === 'noul' && completion.disposition === 'qualified' && completion.probabilityTrue >= 0.5)
            return {
              action: 'done',
              invocations,
              decision: completion,
              trace: {
                questionKind: 'noul',
                probability: completion.probabilityTrue,
                confidence: completion.confidence,
              },
            };
        }
        const questions = planner.planBatch(
          [
            {
              need: 'selection',
              id: 'next_action',
              instruction:
                `User request: ${input.userPrompt}\nSelect the authorized action that advances this request. ` +
                `Observed results: ${JSON.stringify(lastState.artifacts ?? [])}\n` +
                'Choose a helper when its output is needed before the requested action. DONE only when the requested data is present in observations; identity alone is not the requested data. ABSTAIN when no available action can help.',
              candidates: [
                ...proposals
                  .filter((proposal) => !observations.some((observation) => observation.ok && observation.proposalId === proposal.id))
                  .map((proposal) => ({
                    id: proposal.id,
                    label: proposal.description,
                    kind: 'capability',
                  })),
                ...(observations.some((item) => item.ok)
                  ? [
                      {
                        id: 'DONE',
                        label: 'The goal is satisfied by the observations. Return the useful result.',
                        kind: 'control',
                      },
                    ]
                  : []),
                {
                  id: 'ABSTAIN',
                  label: 'No authorized action can satisfy the goal.',
                  kind: 'control',
                },
              ],
            },
          ],
          capabilities,
        );
        const result = await invoke({
          domain: 'tool_routing',
          state: lastState,
          space: {
            domain: 'tool_routing',
            candidateSetVersion: lastState.stateVersion,
            questions,
          },
          backendConfig: engine.backendConfig,
          externalModelId: engine.externalModelId,
          apiKey: engine.apiKey,
          timeoutMs: loop.timeoutMs,
          abortSignal: signal,
        });
        let answer = planner.normalizeBatch(questions, result.answers ?? [], {
          threshold: loop.minConfidence ?? 0,
          lowConfidenceAction: 'abstain',
        })[0]!;
        if (answer.kind !== 'choice' || answer.disposition !== 'qualified')
          return {
            action: 'abstain',
            invocations,
            trace: { questionKind: answer.kind, confidence: answer.confidence },
          };
        const selected = proposals.find((proposal) => answer.kind === 'choice' && proposal.id === answer.selectedId);
        const missingFields = (proposal: (typeof proposals)[number]) => {
          const schema = catalog.find((item) => item.key === proposal.capability.id)?.parametersSchema;
          return (Array.isArray(schema?.required) ? (schema.required as string[]) : []).filter((name) => {
            const property = schema?.properties?.[name] as ToolParametersSchema | undefined;
            return (
              !Object.hasOwn(userValues, name) &&
              property?.const === undefined &&
              property?.default === undefined &&
              !(
                name === 'query' ||
                (name === 'projectId' && projectId) ||
                (name === 'cwd' && workspaceCwd) ||
                (name === 'accountUserId' && input.accountUserId)
              ) &&
              !observations.some(
                (observation) => observation.ok && observation.value && typeof observation.value === 'object' && Object.hasOwn(observation.value, name),
              )
            );
          });
        };
        const missing = selected ? missingFields(selected) : [];
        if (selected && missing.length) {
          const helpers = proposals.filter(
            (proposal) =>
              proposal.id !== selected.id &&
              missingFields(proposal).length === 0 &&
              !observations.some((observation) => observation.ok && observation.proposalId === proposal.id),
          );
          if (helpers.length) {
            const helperQuestions = planner.planBatch(
              [
                {
                  need: 'selection',
                  id: 'resolve_context',
                  instruction: `Which tool provides ${missing.join(', ')} needed by ${selected.description}? Choose ASK_USER if none provides it.`,
                  candidates: [
                    ...helpers.map((proposal) => ({
                      id: proposal.id,
                      label: proposal.description,
                      kind: 'capability',
                    })),
                    {
                      id: 'ASK_USER',
                      label: 'No tool provides the missing information. Ask the user.',
                      kind: 'control',
                    },
                  ],
                },
              ],
              capabilities,
            );
            const helperResult = await invoke({
              domain: 'tool_routing',
              state: lastState,
              space: {
                domain: 'tool_routing',
                candidateSetVersion: lastState.stateVersion,
                questions: helperQuestions,
              },
              backendConfig: engine.backendConfig,
              externalModelId: engine.externalModelId,
              apiKey: engine.apiKey,
              timeoutMs: loop.timeoutMs,
              abortSignal: signal,
            });
            const helper = planner.normalizeBatch(helperQuestions, helperResult.answers ?? [], {
              threshold: loop.minConfidence ?? 0,
              lowConfidenceAction: 'abstain',
            })[0]!;
            if (helper.kind === 'choice' && helper.disposition === 'qualified' && helper.selectedId !== 'ASK_USER') {
              contextTargetId = selected.id;
              answer = helper;
            }
          }
        }
        if (answer.kind !== 'choice') return { action: 'abstain' };
        return {
          invocations,
          action: answer.selectedId === 'DONE' ? 'done' : answer.selectedId === 'ABSTAIN' ? 'abstain' : 'execute',
          proposalId: answer.selectedId,
          decision: answer,
          trace: {
            questionKind: 'choice',
            confidence: answer.confidence,
            probability: answer.probabilities[answer.selectedId],
          },
        };
      },
      failedInvocationTrace: () => invocations,
      resolveArguments: async (proposal, observations) => {
        const schema = catalog.find((item) => item.key === proposal.capability.id)?.parametersSchema;
        if (!schema) throw new Error('capability_schema_missing');
        return resolveProposalArguments(schema, proposal, startInput, workspaceCwd, observations, userValues);
      },
      guardEffect: (args) =>
        guard.check({
          ...args,
          runId: session.execution.runId,
          allowedArgumentSources: ARGUMENT_SOURCES,
        }),
      executeEffect: async ({ proposal, arguments: args }) => {
        const item = catalog.find((candidate) => candidate.key === proposal.capability.id);
        const tool = item && tools[item.name];
        if (!tool?.execute) return { ok: false, error: 'capability_executor_missing' };
        try {
          const value = await withoutSystem2(() => tool.execute!(args, session.execution.signal));
          userValues = {};
          const failed = value && typeof value === 'object' && ('error' in value || ('success' in value && value.success === false));
          return failed
            ? {
                ok: false,
                error: JSON.stringify(value),
                evidence: [proposal.capability.id],
              }
            : {
                ok: true,
                value,
                presentation: item?.parametersSchema?.['x-result-presentation'],
                evidence: [proposal.capability.id],
              };
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            evidence: [proposal.capability.id],
          };
        }
      },
    };
    const decideClosed = execution.decide;
    execution.decide = async (step) => {
      try {
        return await decideClosed(step);
      } catch (error) {
        const operation = loop.escalateTo;
        if (!inspectRequest && fallbackTrigger(error) === 'low_confidence' && (!operation || !loop.fallbackOn.includes('low_confidence')))
          return { action: 'abstain', invocations };
        if (inspectRequest || !operation || !loop.fallbackOn.includes(fallbackTrigger(error)) || !this.generativeRouter) throw error;
        const live = resolveCognitivePolicy(await this.agents.queryAgentById(input.agentId)).policy;
        const route = policy.routes[operation];
        // Escalation authority is frozen at start and may only shrink during execution.
        if (
          !route?.engines.length ||
          route.engines.some(
            (ref) =>
              !live.routes[operation]?.engines.some((allowed) => allowed.kind === ref.kind && allowed.id === ref.id) ||
              live.deniedEngines.some((denied) => denied.kind === ref.kind && denied.id === ref.id),
          )
        )
          throw new Error('generation_route_revoked');
        const started = Date.now();
        let calls = 0;
        const response = await withCognitiveOperationEvents(
          { agentId: agent.id },
          (event) => {
            if (event.payload.operation !== operation || event.payload.engine?.kind !== 'model') return;
            if (event.payload.outcome === 'requested') calls++;
            invocations.push({
              kind: 'generation',
              engine: {
                kind: 'model',
                configuredEngineId: event.payload.engine.id,
                provider: 'configured',
              },
              fallback: event.payload.reason,
              durationMs: Date.now() - started,
              outcome: event.payload.outcome,
            });
          },
          () =>
            this.generativeRouter!.createModel(policy, operation, {}).doGenerate({
              abortSignal: step.signal,
              prompt: [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: JSON.stringify({
                        request: input.userPrompt,
                        observations: step.observations,
                        instruction:
                          'Perform the configured operation using the supplied evidence. Do not claim external actions that are absent from observations.',
                      }),
                    },
                  ],
                },
              ],
            }),
        );
        const text = response.content
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('');
        return {
          action: 'observe',
          generativeInvocations: calls || 1,
          invocations,
          observation: {
            id: `observation:${step.observations.length + 1}`,
            proposalId: `operation:${operation}`,
            capability: {
              kind: 'tool',
              id: `operation:${operation}`,
              transport: 'configured-model',
            },
            arguments: { request: input.userPrompt },
            ok: true,
            value: { text },
            evidence: [`policy:${effective.effectivePolicyHash}:${operation}`],
          },
        };
      }
    };
    const session: ClosedConversationExecutionSession = {
      ownerId: input.accountUserId ?? agent.id,
      startInput,
      execution,
      resume: (values, saved) => {
        userValues = values;
        pendingProposalId = saved.pendingProposalId;
        return {
          ...session.execution,
          initialState: {
            observations: saved.observations ?? [],
            completedEffectFingerprints: saved.completedEffectFingerprints,
            steps: saved.steps ?? 0,
            effects: saved.effects ?? 0,
            trace: saved.trace ?? [],
          },
        };
      },
      persistResult: (result) =>
        this.persistResult(startInput, result, {
          kind: 'decision',
          provider: engine.backend ?? 'decision',
          model: engine.externalModelId,
          configuredEngineId: engine.ref.id,
        }),
    };
    if (!checkpoint && !inspectRequest)
      await this.messages.createUserConversationMessage(conversation.id as UUID, [{ type: 'text', text: input.userPrompt }], input.accountUserId);
    return session;
  }

  private async persistResult(
    input: StartConversationGenerationInput,
    result: ClosedExecutionResult,
    engine: {
      kind: 'decision';
      provider: string;
      model?: string;
      configuredEngineId: string;
    },
  ): Promise<void> {
    const collections = result.observations.flatMap((observation) => {
      const collection = observation.ok ? projectOperationalCollection(observation.id, observation.value, observation.presentation) : null;
      return collection ? [collection] : [];
    });
    const displayValue = (observation: ClosedObservation) => {
      const collection = collections.find((item) => item.sourceObservationId === observation.id);
      return collection && collection.presentation.kind !== 'raw' ? collection.rows : observation.value;
    };
    const operationalResult = OperationalResultSchema.parse({
      version: 2,
      engine,
      durationMs: result.trace.reduce((sum, entry) => sum + entry.durationMs, 0),
      traceRefs: [],
      effectivePolicyHash: result.effectivePolicyHash,
      capabilitySetHash: result.capabilitySetHash,
      outcomes: [
        ...result.trace
          .filter((entry) => entry.kind === 'decision' && entry.normalized)
          .map((entry) => ({
            kind: 'decision',
            id: `decision:${entry.sequence}`,
            questionId: entry.questionId,
            questionKind: entry.questionKind,
            answer: entry.normalized,
            disposition: (entry.normalized as { disposition: string }).disposition,
            threshold: entry.threshold ?? 0,
            evidence: [],
          })),
        ...result.trace
          .filter((entry) => entry.kind === 'effect' && entry.effectIdentity)
          .map((entry) => ({
            kind: 'tool_call',
            id: `effect:${entry.sequence}`,
            proposalId: entry.effectIdentity!.proposalId,
            capabilityId: entry.effectIdentity!.capabilityId,
            effectFingerprint: entry.effectIdentity!.fingerprint,
            arguments: result.observations.find((observation) => observation.proposalId === entry.effectIdentity!.proposalId)?.arguments ?? {},
          })),
        ...result.observations.map((observation) => ({
          kind: 'observation',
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
          ...(!observation.ok
            ? {
                error: {
                  code: 'tool_failed',
                  message: observation.error,
                  recoverable: true,
                },
              }
            : {}),
        })),
        ...collections,
        {
          kind: 'conclusion',
          id: 'conclusion',
          status: result.status === 'waiting_input' ? 'partial' : result.status,
          stopReason: result.stopReason,
          failedOperation: result.failedOperation ?? (result.status !== 'completed' ? { operation: 'loop' } : undefined),
          ...(result.status !== 'completed' ? { partialResult: result.observations.filter((observation) => observation.ok).map(displayValue) } : {}),
          result: result.observations.filter((observation) => observation.ok).map(displayValue),
          recoverableAction: {
            kind: result.status === 'completed' ? 'none' : result.status === 'waiting_input' ? 'resume' : 'retry',
          },
        },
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
    if (Object.hasOwn(values, name)) bindings[name] = { kind: 'user_input', schema: property };
    else if (property['x-argument-source']) bindings[name] = ArgumentSourceSchema.parse(property['x-argument-source']);
    else if (property.const !== undefined) bindings[name] = { kind: 'constant', value: property.const };
    else if (property.default !== undefined) bindings[name] = { kind: 'schema_default' };
    else if (name === 'projectId' && input.projectId) bindings[name] = { kind: 'active_project', field: 'id' };
    else if (name === 'cwd' && workspaceCwd) bindings[name] = { kind: 'workspace_context', field: 'cwd' };
    else if (name === 'accountUserId' && input.accountUserId) bindings[name] = { kind: 'authenticated_identity', claim: 'id' };
    else {
      const prior = observations.findLast(
        (observation) => observation.ok && observation.value && typeof observation.value === 'object' && Object.hasOwn(observation.value, name),
      );
      if (prior)
        bindings[name] = {
          kind: 'prior_result',
          observationId: prior.id,
          jsonPath: `$.${name}`,
        };
      else if (name === 'query')
        bindings[name] = {
          kind: 'message_slot',
          slot: 'request',
          validator: 'tool-schema',
        };
    }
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
