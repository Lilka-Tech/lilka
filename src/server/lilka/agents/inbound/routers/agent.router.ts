import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { throwResourceDeletionError } from '@/server/shared/trpc/resource-deletion-error';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AgentRuntimeInspector, RuntimeInspectionSchema } from '../../application/services/agent-runtime-inspection.service';
import { CopyAgentToProjectUseCase } from '../../domain/use-cases/copy-agent-to-project.use-case';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { EvaluateSpecializedAgentPreflightUseCase } from '../../domain/use-cases/evaluate-specialized-agent-preflight.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { QueryAgentsByIdsUseCase } from '../../domain/use-cases/query-agents-by-ids.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import type {
  AgentListResponse,
  AgentResponse,
  CopyAgentToProjectInput,
  CreateAgentInput,
  DeleteAgentInput,
  QueryAgentByIdInput,
  QueryAgentsByIdsInput,
  QueryAgentsByProjectInput,
  SpecializedAgentPreflightInput,
  UpdateAgentInput,
} from '../dtos/agent.dto';
import {
  AgentListResponseSchema,
  AgentResponseSchema,
  CopyAgentToProjectSchema,
  CreateAgentSchema,
  DeleteAgentSchema,
  QueryAgentByIdSchema,
  QueryAgentsByIdsSchema,
  QueryAgentsByProjectSchema,
  SpecializedAgentPreflightInputSchema,
  SpecializedAgentPreflightResultSchema,
  toAgentListResponse,
  toAgentResponse,
  UpdateAgentSchema,
} from '../dtos/agent.dto';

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
    private readonly runtimeInspector: AgentRuntimeInspector,
    private readonly specializedAgentPreflightUseCase: EvaluateSpecializedAgentPreflightUseCase,
  ) {}

  @Query({
    output: AgentListResponseSchema,
  })
  async queryAgents(): Promise<AgentListResponse> {
    this.logger.info('Querying agents');

    const agents = await this.queryAgentsUseCase.execute();

    return toAgentListResponse(agents);
  }

  @Query({
    input: QueryAgentsByProjectSchema,
    output: AgentListResponseSchema,
  })
  async queryAgentsByProject(@Input() data: QueryAgentsByProjectInput): Promise<AgentListResponse> {
    this.logger.info(`Querying agents for project ${data.projectId}`);

    const agents = await this.queryAgentsUseCase.execute(data.projectId);

    return toAgentListResponse(agents);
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
    input: z.object({
      agentId: UuidSchema,
      projectId: UuidSchema,
      userPrompt: z.string().max(20_000).optional(),
      selectedToolName: z.string().max(200).optional(),
    }),
    output: RuntimeInspectionSchema,
  })
  async queryAgentEffectiveRuntime(@Input() data: { agentId: string; projectId: string; userPrompt?: string; selectedToolName?: string }) {
    const agent = await this.queryAgentByIdUseCase.execute(data.agentId as never);
    return this.runtimeInspector.inspect({ agent, ...data });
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

  @Query({
    input: SpecializedAgentPreflightInputSchema,
    output: SpecializedAgentPreflightResultSchema,
  })
  async specializedAgentPreflight(@Input() data: SpecializedAgentPreflightInput) {
    return this.specializedAgentPreflightUseCase.execute(data);
  }

  @Mutation({
    input: CopyAgentToProjectSchema,
    output: AgentResponseSchema,
  })
  async copyAgentToProject(@Input() data: CopyAgentToProjectInput): Promise<AgentResponse> {
    this.logger.info(`Copying agent ${data.agentId} to project ${data.targetProjectId}`);

    const agent = await this.copyAgentToProjectUseCase
      .execute(data.agentId, data.targetProjectId, {
        selectedProjectSkillIds: data.selectedProjectSkillIds,
      })
      .catch(throwAgentMutationError);

    return toAgentResponse(agent);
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
