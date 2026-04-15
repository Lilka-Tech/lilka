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
    const agents = await this.queryAgentsUseCase.execute();
    return this.agentFormatter.toAgentListResponse(agents);
  }

  @Query({
    input: QueryAgentByIdInput,
    output: AgentResponseDto.QueryAgentByIdOutput,
  })
  async queryAgentById(@Input() id: string) {
    const agent = await this.queryAgentByIdUseCase.execute(id);
    return agent ? this.agentFormatter.toAgentResponse(agent) : null;
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: AgentResponseDto.MutationCreateAgentOutput,
  })
  async createAgent(@Input() data: CreateAgentInput) {
    const agent = await this.domainErrorMapper.runMapped(() =>
      this.createAgentUseCase.execute(data),
    );
    return this.agentFormatter.toAgentResponse(agent);
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: AgentResponseDto.MutationUpdateAgentOutput,
  })
  async updateAgent(@Input() data: UpdateAgentInput) {
    const agent = await this.domainErrorMapper.runMapped(() =>
      this.updateAgentUseCase.execute(data),
    );
    return agent ? this.agentFormatter.toAgentResponse(agent) : null;
  }

  @Mutation({
    input: MutationDeleteAgentInput,
    output: AgentResponseDto.MutationDeleteAgentOutput,
  })
  async deleteAgent(@Input() id: string) {
    await this.deleteAgentUseCase.execute(id);
  }
}
