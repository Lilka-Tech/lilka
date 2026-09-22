import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CognitiveEngineCatalogService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { throwResourceDeletionError } from '@/server/shared/trpc/resource-deletion-error';
import { AgentRuntimeProfileIdSchema } from '@/server/shared/types/agent-runtime-behavior';
import { CognitiveEngineRefSchema } from '@/server/shared/types/cognitive-policy';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AgentRuntimeInspector, RuntimeInspectionSchema } from '../../application/services/agent-runtime-inspection.service';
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

function changesRuntime(data: UpdateAgentInput) {
  return 'runtimeProfile' in data || 'runtimeBehaviorOverrides' in data || 'cognitivePolicy' in data;
}

async function validateRuntimeUpdate(
  existing: any,
  data: UpdateAgentInput,
  policyService: ProjectRuntimeContextPolicyService | undefined,
  catalog: CognitiveEngineCatalogService,
) {
  if (!existing || !policyService || !changesRuntime(data)) return;
  const candidate = { ...existing, ...data } as typeof existing;
  const policy = await policyService.resolveEffectivePolicy(candidate, candidate.scopeProjectId);
  if (policy.controller !== 'closed') return;
  const diagnostics = [...policy.compatibilityDiagnostics, ...(await catalog.inspect(policy))];
  if (!diagnostics.length) return;
  throw new TRPCError({ code: 'BAD_REQUEST', message: diagnostics.map((item) => `${item.operation}: ${item.code}: ${item.message}`).join('; ') });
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
    @Optional() private readonly compositionSeeds: AgentCompositionSeedService | undefined,
    @Optional() private readonly projectRuntimeContextPolicy: ProjectRuntimeContextPolicyService | undefined,
    @Optional() private readonly runtimeInspectionPort?: RuntimeInspectionPort,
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
    const agent = await this.queryAgentByIdUseCase.execute(input.agentId as never);
    if (!agent) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found in project' });
    if (!this.projectRuntimeContextPolicy) throw new Error('Runtime policy service unavailable');
    return new AgentRuntimeInspector(this.projectRuntimeContextPolicy, this.cognitiveCatalog, this.runtimeInspectionPort).inspect({ agent, ...input });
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

    await validateRuntimeUpdate(existing, data, this.projectRuntimeContextPolicy, this.cognitiveCatalog);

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
