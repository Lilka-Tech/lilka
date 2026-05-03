import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type CreateAgentInput,
  MutationCreateAgentInput,
  MutationUpdateAgentInput,
  QueryAgentByIdInput,
  type UpdateAgentInput,
} from '@/server/lilka/agents/domain/dtos/agent.dto';
import { AgentResponseDto } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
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
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    output: AgentResponseDto.QueryAgentsOutput,
  })
  async queryAgents() {
    this.logger.info(`input={}`);
    try {
      const agents = await this.queryAgentsUseCase.execute();
      const result = this.agentFormatter.toAgentListResponse(agents);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryAgentByIdInput,
    output: AgentResponseDto.QueryAgentByIdOutput,
  })
  async queryAgentById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [agent, err] = await this.queryAgentByIdUseCase.execute(data.id);
      if (err) throw err;
      const result = agent ? this.agentFormatter.toAgentResponse(agent) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: AgentResponseDto.MutationCreateAgentOutput,
  })
  async createAgent(@Input() data: CreateAgentInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [agent, agentErr] = await this.domainErrorMapper.runMapped(() => this.createAgentUseCase.execute(data));
      if (agentErr || !agent) throw agentErr || new Error('Failed to create agent');
      const result = this.agentFormatter.toAgentResponse(agent);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: AgentResponseDto.MutationUpdateAgentOutput,
  })
  async updateAgent(@Input() data: UpdateAgentInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const agent = await this.domainErrorMapper.runMapped(() => this.updateAgentUseCase.execute(data));
      const result = agent ? this.agentFormatter.toAgentResponse(agent) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteAgent(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.deleteAgentUseCase.execute(data.id);
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
