import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import {
  AgentListResponse,
  AgentListResponseSchema,
  AgentResponse,
  AgentResponseSchema,
  CreateAgentInput,
  CreateAgentSchema,
  DeleteAgentInput,
  DeleteAgentResponse,
  DeleteAgentResponseSchema,
  DeleteAgentSchema,
  QueryAgentByIdInput,
  QueryAgentByIdResponseSchema,
  QueryAgentByIdSchema,
  UpdateAgentInput,
  UpdateAgentResponseSchema,
  UpdateAgentSchema,
} from '../dtos/agent.dto';
import { AgentFormatter } from '../formatters/agent.formatter';

@Router({ alias: 'agentRouter' })
export class AgentRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
    private readonly agentFormatter: AgentFormatter,
  ) {}

  @Query({
    output: AgentListResponseSchema,
  })
  async queryAgents(): Promise<AgentListResponse> {
    this.logger.info('Querying agents');

    const agents = await this.queryAgentsUseCase.execute();

    return this.agentFormatter.toAgentListResponse(agents);
  }

  @Query({
    input: QueryAgentByIdSchema,
    output: QueryAgentByIdResponseSchema,
  })
  async queryAgentById(@Input() data: QueryAgentByIdInput): Promise<AgentResponse | null> {
    this.logger.info(`Querying agent with id ${data.id}`);

    const agent = await this.queryAgentByIdUseCase.execute(data.id);

    return agent ? this.agentFormatter.toAgentResponse(agent) : null;
  }

  @Mutation({
    input: CreateAgentSchema,
    output: AgentResponseSchema,
  })
  async createAgent(@Input() data: CreateAgentInput): Promise<AgentResponse> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const agent = await this.createAgentUseCase.execute(data);

    return this.agentFormatter.toAgentResponse(agent);
  }

  @Mutation({
    input: UpdateAgentSchema,
    output: UpdateAgentResponseSchema,
  })
  async updateAgent(@Input() data: UpdateAgentInput): Promise<AgentResponse | null> {
    this.logger.info(`Updating agent with id ${data.id}`);

    const agent = await this.updateAgentUseCase.execute(data.id, data);

    return agent ? this.agentFormatter.toAgentResponse(agent) : null;
  }

  @Mutation({
    input: DeleteAgentSchema,
    output: DeleteAgentResponseSchema,
  })
  async deleteAgent(@Input() data: DeleteAgentInput): Promise<DeleteAgentResponse> {
    this.logger.info(`Deleting agent with id ${data.id}`);

    await this.deleteAgentUseCase.execute(data.id);

    return { success: true };
  }
}
