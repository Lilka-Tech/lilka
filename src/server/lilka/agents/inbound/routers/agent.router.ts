import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CognitiveEngineCatalogService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service';
import { DECISION_OPERATION } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import type { DecisionDomain } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ClosedConversationSessionService } from '@/server/lilka/messages/domain/services/closed-conversation-session.service';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { throwResourceDeletionError } from '@/server/shared/trpc/resource-deletion-error';
import { AgentRuntimeProfileIdSchema } from '@/server/shared/types/agent-runtime-behavior';
import { COGNITIVE_OPERATIONS, CognitiveEngineRefSchema, type CognitiveOperation } from '@/server/shared/types/cognitive-policy';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { CopyAgentToProjectUseCase } from '../../domain/use-cases/copy-agent-to-project.use-case';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { QueryAgentsByIdsUseCase } from '../../domain/use-cases/query-agents-by-ids.use-case';
import { QueryDecisionModelsUseCase } from '../../domain/use-cases/query-decision-models.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { AgentCompositionSeedService, type InstallCompositionSeedsInput } from '../../outbound/seed/agent-composition-seed.service';
import type {
  AgentListResponse,
  AgentResponse,
  CognitiveEngineListResponse,
  CopyAgentToProjectInput,
  CreateAgentInput,
  DecisionModelListResponse,
  DeleteAgentInput,
  QueryAgentByIdInput,
  QueryAgentsByIdsInput,
  QueryAgentsByProjectInput,
  UpdateAgentInput,
} from '../dtos/agent.dto';
import {
  AgentListResponseSchema,
  AgentResponseSchema,
  CognitiveEngineListResponseSchema,
  CopyAgentToProjectSchema,
  CreateAgentSchema,
  DecisionModelListResponseSchema,
  DeleteAgentSchema,
  QueryAgentByIdSchema,
  QueryAgentsByIdsSchema,
  QueryAgentsByProjectSchema,
  toAgentListResponse,
  toAgentResponse,
  UpdateAgentSchema,
} from '../dtos/agent.dto';

const RuntimeInspectionSchema = z.object({
  controller: z.enum(['closed', 'generative']),
  effectivePolicyHash: z.string(),
  capabilitySetHash: z.string().nullable(),
  capabilitySetHashStatus: z.enum(['runtime_snapshot_required', 'available']),
  memoryRetrieval: z.boolean(),
  knowledgeRetrieval: z.boolean(),
  toolFilter: z.object({ denyAll: z.boolean().optional(), denied: z.array(z.string()).optional(), allowed: z.array(z.string()).optional() }).nullable(),
  hasSubagentRoute: z.boolean(),
  loopEngine: z.object({ kind: z.enum(['model', 'decision', 'acp', 'none']), ref: z.string().nullable() }),
  toolRoutingEngine: z.object({ kind: z.enum(['model', 'decision', 'acp', 'none']), ref: z.string().nullable() }),
  operations: z.array(
    z.object({
      operation: z.enum(COGNITIVE_OPERATIONS),
      controller: z.enum(['closed', 'generative']),
      engine: z.object({ kind: z.enum(['model', 'decision', 'acp']), ref: z.string(), name: z.string(), capabilities: z.array(z.string()) }).nullable(),
      questionKind: z.enum(['choice', 'score', 'noul']).nullable(),
      fallbackOn: z.array(z.string()),
      onUnsupported: z.enum(['error', 'skip']).nullable(),
      source: z.enum(['agent', 'project_default', 'project_restriction']).nullable(),
      capabilityScope: z.object({
        denyAll: z.boolean().optional(),
        allowed: z.array(z.string()),
        denied: z.array(z.string()),
        dynamicCatalog: z.literal(true),
      }),
      argumentCoverage: z.object({
        status: z.enum(['dynamic', 'not_applicable']),
        sources: z.array(z.string()),
        capabilities: z.array(z.unknown()).optional(),
      }),
      contract: z.unknown().optional(),
      contractStatus: z.enum(['available', 'not_applicable', 'unavailable']),
      contractReason: z.string().optional(),
      materialization: z.array(z.unknown()).optional(),
      executionLimits: z.unknown().optional(),
      completionProbabilityThreshold: z.number().optional(),
      limits: z.object({ timeoutMs: z.number().nullable(), maxRetries: z.number().nullable(), minConfidence: z.number().nullable() }),
      status: z.enum(['compatible', 'unavailable', 'incompatible', 'unconfigured']),
      diagnostics: z.array(z.object({ code: z.string(), message: z.string() })),
    }),
  ),
  compatibilityDiagnostics: z.array(z.object({ code: z.string(), operation: z.enum(COGNITIVE_OPERATIONS).optional(), message: z.string() })),
});

function questionKindFor(operation: CognitiveOperation, controller: 'closed' | 'generative'): 'choice' | 'score' | 'noul' | null {
  if (controller !== 'closed') return null;
  if (operation === 'memory_selection' || operation === 'knowledge_selection' || operation === 'context_selection') return 'score';
  if (operation === 'reasoning' || operation === 'generation' || operation === 'coding' || operation === 'memory_write') return null;
  return 'choice';
}

@Router()
export class AgentRouter {
  constructor(
    @InjectPinoLogger(AgentRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly queryAgentsByIdsUseCase: QueryAgentsByIdsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
    private readonly copyAgentToProjectUseCase: CopyAgentToProjectUseCase,
    private readonly queryDecisionModelsUseCase: QueryDecisionModelsUseCase,
    private readonly cognitiveCatalog: CognitiveEngineCatalogService,
    @Optional() private readonly compositionSeeds?: AgentCompositionSeedService,
    @Optional() private readonly projectRuntimeContextPolicy?: ProjectRuntimeContextPolicyService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  @Mutation({
    input: z
      .object({ projectId: UuidSchema, decisionEngine: CognitiveEngineRefSchema.optional(), generativeEngine: CognitiveEngineRefSchema.optional() })
      .strict(),
    output: z.object({
      version: z.number(),
      agents: z.object({
        system1Only: AgentResponseSchema,
        system1First: AgentResponseSchema,
        system2First: AgentResponseSchema,
        system2Only: AgentResponseSchema,
      }),
      missingConfiguration: z.array(z.string()),
    }),
  })
  async installCompositionSeeds(@Input() input: InstallCompositionSeedsInput) {
    if (!this.compositionSeeds) throw new Error('Composition seed installer unavailable');
    const result = await this.compositionSeeds.install(input);
    return {
      ...result,
      agents: {
        system1Only: toAgentResponse(result.agents.system1Only),
        system1First: toAgentResponse(result.agents.system1First),
        system2First: toAgentResponse(result.agents.system2First),
        system2Only: toAgentResponse(result.agents.system2Only),
      },
    };
  }

  @Query({ output: CognitiveEngineListResponseSchema })
  async cognitiveEngines(): Promise<CognitiveEngineListResponse> {
    return this.cognitiveCatalog.list();
  }

  @Query({
    output: AgentListResponseSchema,
  })
  async queryAgents(): Promise<AgentListResponse> {
    this.logger.info('Querying agents');

    const agents = await this.queryAgentsUseCase.execute();

    // Behavior-owned agents (marker set) are managed in the Behaviors hub and never user-selectable.
    return toAgentListResponse(agents.filter((agent) => !agent.behaviorKey));
  }

  @Query({
    input: QueryAgentsByProjectSchema,
    output: AgentListResponseSchema,
  })
  async queryAgentsByProject(@Input() data: QueryAgentsByProjectInput): Promise<AgentListResponse> {
    this.logger.info(`Querying agents for project ${data.projectId}`);

    const agents = await this.queryAgentsUseCase.execute(data.projectId);

    // Behavior-owned agents (marker set) are managed in the Behaviors hub and hidden from Workshop.
    return toAgentListResponse(agents.filter((agent) => !agent.behaviorKey));
  }

  @Query({
    input: QueryAgentByIdSchema,
    output: AgentResponseSchema,
  })
  async queryAgentById(@Input() data: QueryAgentByIdInput): Promise<AgentResponse> {
    this.logger.info(`Querying agent with id ${data.id}`);

    const agent = await this.queryAgentByIdUseCase.execute(data.id);

    return toAgentResponse(agent);
  }

  @Query({
    input: QueryAgentsByIdsSchema,
    output: AgentListResponseSchema,
  })
  async queryAgentsByIds(@Input() data: QueryAgentsByIdsInput): Promise<AgentListResponse> {
    this.logger.info(`Querying ${data.ids.length} agents by ids`);

    const agents = await this.queryAgentsByIdsUseCase.execute(data.ids);

    return toAgentListResponse(agents);
  }

  @Mutation({
    input: CreateAgentSchema,
    output: AgentResponseSchema,
  })
  async createAgent(@Input() data: CreateAgentInput): Promise<AgentResponse> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const agent = await this.createAgentUseCase.execute(data).catch(throwAgentMutationError);

    return toAgentResponse(agent);
  }

  @Mutation({
    input: UpdateAgentSchema,
    output: AgentResponseSchema,
  })
  async updateAgent(@Input() data: UpdateAgentInput): Promise<AgentResponse> {
    this.logger.info(`Updating agent with id ${data.id}`);

    const existing = await this.queryAgentByIdUseCase.execute(data.id).catch(() => null);
    if (existing?.behaviorKey) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'This agent is managed in the Behaviors hub' });
    }

    if (existing && this.projectRuntimeContextPolicy && ('runtimeProfile' in data || 'runtimeBehaviorOverrides' in data || 'cognitivePolicy' in data)) {
      const candidate = { ...existing, ...data } as typeof existing;
      const policy = await this.projectRuntimeContextPolicy.resolveEffectivePolicy(candidate, candidate.scopeProjectId);
      if (policy.controller === 'closed') {
        const diagnostics = [...policy.compatibilityDiagnostics, ...(await this.cognitiveCatalog.inspect(policy))];
        if (diagnostics.length)
          throw new TRPCError({ code: 'BAD_REQUEST', message: diagnostics.map((item) => `${item.operation}: ${item.code}: ${item.message}`).join('; ') });
      }
    }

    const agent = await this.updateAgentUseCase.execute(data.id, data).catch(throwAgentMutationError);

    return toAgentResponse(agent);
  }

  @Mutation({
    input: DeleteAgentSchema,
    output: AgentResponseSchema,
  })
  async deleteAgent(@Input() data: DeleteAgentInput): Promise<AgentResponse> {
    this.logger.info(`Deleting agent with id ${data.id}`);

    try {
      const agent = await this.deleteAgentUseCase.execute(data.id);
      return toAgentResponse(agent);
    } catch (error) {
      throwResourceDeletionError(error);
    }
  }

  @Mutation({
    input: CopyAgentToProjectSchema,
    output: AgentResponseSchema,
  })
  async copyAgentToProject(@Input() data: CopyAgentToProjectInput): Promise<AgentResponse> {
    this.logger.info(`Copying agent ${data.agentId} to project ${data.targetProjectId}`);

    const agent = await this.copyAgentToProjectUseCase.execute(data.agentId, data.targetProjectId, {
      selectedProjectSkillIds: data.selectedProjectSkillIds,
    });

    return toAgentResponse(agent);
  }

  @Query({
    input: z.object({
      agentId: UuidSchema,
      projectId: UuidSchema,
      userPrompt: z.string().max(20000).optional(),
      selectedToolName: z.string().max(200).optional(),
    }),
    output: RuntimeInspectionSchema,
  })
  async queryAgentEffectiveRuntime(@Input() input: { agentId: string; projectId: string; userPrompt?: string; selectedToolName?: string }) {
    if (!this.projectRuntimeContextPolicy) throw new Error('Runtime policy service unavailable');
    const agent = await this.queryAgentByIdUseCase.execute(input.agentId as never);
    if (!agent || agent.scopeProjectId !== input.projectId) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found in project' });
    }
    const [policy, summary, catalog] = await Promise.all([
      this.projectRuntimeContextPolicy.resolveEffectivePolicy(agent, input.projectId),
      this.projectRuntimeContextPolicy.resolveEffectivePolicySummary(agent, input.projectId),
      this.cognitiveCatalog.list(),
    ]);
    const descriptors = new Map(catalog.map((entry) => [`${entry.ref.kind}:${entry.ref.id}`, entry]));
    const catalogDiagnostics = await this.cognitiveCatalog.inspect(policy);
    const compatibilityDiagnostics = [
      ...policy.compatibilityDiagnostics,
      ...catalogDiagnostics.map((entry) => ({ code: entry.code, operation: entry.operation, message: entry.message })),
    ];
    let inspection: Awaited<ReturnType<ClosedConversationSessionService['inspect']>> = null;
    let capabilityInspection: Awaited<ReturnType<ClosedConversationSessionService['inspectCapabilities']>> | null = null;
    if (this.moduleRef) {
      try {
        capabilityInspection = await this.moduleRef.get(ClosedConversationSessionService, { strict: false }).inspectCapabilities({
          agentId: input.agentId as never,
          projectId: input.projectId as never,
          userPrompt: input.userPrompt ?? '',
        });
      } catch (error) {
        compatibilityDiagnostics.push({
          code: 'capability_inspection_unavailable',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (policy.controller === 'closed' && this.moduleRef) {
      try {
        inspection = await this.moduleRef.get(ClosedConversationSessionService, { strict: false }).inspect({
          agentId: input.agentId as never,
          projectId: input.projectId as never,
          userPrompt: input.userPrompt ?? '',
        });
      } catch (error) {
        compatibilityDiagnostics.push({
          code: 'closed_inspection_unavailable',
          operation: 'loop',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const runtimeFacts = inspection ?? capabilityInspection;
    const operations = await Promise.all(
      COGNITIVE_OPERATIONS.map(async (operation) => {
        const route = policy.routes[operation];
        const engineRef = route?.engines[0];
        const descriptor = engineRef ? descriptors.get(`${engineRef.kind}:${engineRef.id}`) : undefined;
        let operationInspection: { contract: unknown; materialization: unknown[] } | null = operation === 'loop' ? inspection : null;
        const domain =
          operation === 'context_selection'
            ? 'knowledge_gate'
            : (Object.entries(DECISION_OPERATION).find(([, value]) => value === operation)?.[0] as DecisionDomain | undefined);
        if (operation !== 'loop' && engineRef?.kind === 'decision' && domain && runtimeFacts?.state && this.moduleRef) {
          try {
            operationInspection = await this.moduleRef.get(DecisionOrchestratorService, { strict: false }).inspectOperation(
              {
                agent: { ...agent, cognitivePolicy: policy } as never,
                domain,
                state: runtimeFacts.state,
                context: { selectedToolName: input.selectedToolName },
              },
              operation,
            );
          } catch (error) {
            compatibilityDiagnostics.push({
              code: 'operation_contract_unavailable',
              operation,
              message: error instanceof Error ? error.message : String(error),
            });
          }
        }
        const diagnostics = compatibilityDiagnostics.filter((entry) => entry.operation === operation);
        const status = !route?.engines.length
          ? 'unconfigured'
          : diagnostics.length
            ? descriptor?.unavailableReason
              ? 'unavailable'
              : 'incompatible'
            : 'compatible';
        return {
          operation,
          controller: policy.controller,
          engine: engineRef
            ? {
                kind: engineRef.kind,
                ref: engineRef.id,
                name: descriptor?.name ?? engineRef.id,
                capabilities: descriptor?.capabilities ?? [],
              }
            : null,
          questionKind: operationInspection
            ? ((operationInspection.contract as { providerNeutral?: { space?: { questions?: Array<{ kind: 'choice' | 'score' | 'noul' }> } } })?.providerNeutral
                ?.space?.questions?.[0]?.kind ?? questionKindFor(operation, policy.controller))
            : engineRef?.kind === 'decision'
              ? questionKindFor(operation, 'closed')
              : null,
          contractStatus: operationInspection ? 'available' : engineRef?.kind === 'decision' ? 'unavailable' : 'not_applicable',
          ...(!operationInspection
            ? {
                contractReason:
                  engineRef?.kind === 'decision'
                    ? 'decision_contract_unavailable'
                    : engineRef
                      ? 'generative_operation_has_no_system1_contract'
                      : 'operation_unconfigured',
              }
            : {}),
          fallbackOn: route?.fallbackOn ?? [],
          onUnsupported: route?.onUnsupported ?? null,
          source: policy.provenance[`routes.${operation}`]?.source ?? null,
          capabilityScope: {
            ...(policy.toolFilter?.denyAll ? { denyAll: true } : {}),
            allowed: policy.toolFilter?.allowed ?? [],
            denied: policy.toolFilter?.denied ?? [],
            dynamicCatalog: true as const,
          },
          argumentCoverage: {
            status: route?.engines.length ? ('dynamic' as const) : ('not_applicable' as const),
            sources: [...new Set(runtimeFacts?.materialization.flatMap((item) => Object.values(item.arguments).map((argument) => argument.source)) ?? [])],
            capabilities: runtimeFacts?.materialization ?? [],
          },
          ...(operationInspection
            ? {
                contract: operationInspection.contract,
                materialization: operationInspection.materialization,
                executionLimits: inspection?.limits,
                completionProbabilityThreshold: operation === 'loop' ? inspection?.completionProbabilityThreshold : undefined,
              }
            : {}),
          limits: {
            timeoutMs: route?.timeoutMs ?? null,
            maxRetries: route?.maxRetries ?? null,
            minConfidence: route?.minConfidence ?? null,
          },
          status,
          diagnostics: diagnostics.map(({ code, message }) => ({ code, message })),
        };
      }),
    );
    return RuntimeInspectionSchema.parse({
      ...summary,
      effectivePolicyHash: policy.effectivePolicyHash,
      capabilitySetHash: runtimeFacts?.capabilitySetHash ?? null,
      capabilitySetHashStatus: runtimeFacts ? 'available' : 'runtime_snapshot_required',
      operations,
      compatibilityDiagnostics,
    });
  }

  @Mutation({
    input: z
      .object({
        projectId: UuidSchema,
        agentIds: z.array(UuidSchema).min(1).max(100),
        runtimeProfile: AgentRuntimeProfileIdSchema,
        runtimeBehaviorOverrides: z
          .record(z.string(), z.object({ enabled: z.boolean().optional(), prompts: z.record(z.string(), z.string()).optional() }))
          .nullable()
          .optional(),
      })
      .strict(),
    output: z.object({ updated: z.number() }),
  })
  async bulkApplyAgentRuntimeProfile(
    @Input()
    input: {
      projectId: string;
      agentIds: string[];
      runtimeProfile: z.infer<typeof AgentRuntimeProfileIdSchema>;
      runtimeBehaviorOverrides?: Record<string, { enabled?: boolean; prompts?: Record<string, string> }> | null;
    },
  ) {
    let updated = 0;
    for (const agentId of input.agentIds) {
      const agent = await this.queryAgentByIdUseCase.execute(agentId as never).catch(() => null);
      if (!agent || agent.scopeProjectId !== input.projectId || agent.behaviorKey) continue;
      await this.updateAgentUseCase.execute(agentId as never, {
        id: agentId as never,
        runtimeProfile: input.runtimeProfile,
        ...(input.runtimeBehaviorOverrides !== undefined ? { runtimeBehaviorOverrides: input.runtimeBehaviorOverrides } : {}),
      });
      updated += 1;
    }
    return { updated };
  }

  @Query({
    output: DecisionModelListResponseSchema,
  })
  async queryDecisionModels(): Promise<DecisionModelListResponse> {
    this.logger.info('Querying decision models');

    const models = await this.queryDecisionModelsUseCase.execute();

    return models.map((model) => ({ id: model.id, name: model.name, backendKind: model.backendKind }));
  }
}

function throwAgentMutationError(error: unknown): never {
  const code =
    error instanceof ForbiddenException
      ? 'FORBIDDEN'
      : error instanceof ConflictException
        ? 'CONFLICT'
        : error instanceof BadRequestException
          ? 'BAD_REQUEST'
          : error instanceof NotFoundException
            ? 'NOT_FOUND'
            : null;
  if (code) throw new TRPCError({ code, message: (error as Error).message, cause: error });
  throw error;
}
