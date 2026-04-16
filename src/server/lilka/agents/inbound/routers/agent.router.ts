import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateAgentInput,
  MutationCreateAgentInput,
  MutationDeleteAgentInput,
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
    @Inject(DomainErrorMapper) private readonly domainErrorMapper: DomainErrorMapper,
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
  async queryAgentById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id);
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
      const agent = await this.domainErrorMapper.runMapped(() => this.createAgentUseCase.execute(data));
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
    input: MutationDeleteAgentInput,
    output: AgentResponseDto.MutationDeleteAgentOutput,
  })
  async deleteAgent(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.deleteAgentUseCase.execute(id);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
