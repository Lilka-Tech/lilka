import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateAgentInput,
  MutationCreateAgentInput,
  MutationCreateAgentOutput,
  MutationDeleteAgentInput,
  MutationDeleteAgentOutput,
  MutationUpdateAgentInput,
  MutationUpdateAgentOutput,
  QueryAgentByIdInput,
  QueryAgentByIdOutput,
  QueryAgentsOutput,
  type UpdateAgentInput,
} from '@/server/lilka/agents/domain/dtos/agent.dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgentService } from '../../domain/services/agent.service';
import { AgentFormatter } from '../formatters/agent.formatter';

@Router({ alias: 'agentRouter' })
export class AgentRouter {
  constructor(
    @Inject(AgentService) private readonly agentService: AgentService,
    private readonly agentFormatter: AgentFormatter,
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    output: QueryAgentsOutput,
  })
  async queryAgents() {
    const agents = await this.agentService.queryAgents();
    return this.agentFormatter.toDtoList(agents);
  }

  @Query({
    input: QueryAgentByIdInput,
    output: QueryAgentByIdOutput,
  })
  async queryAgentById(@Input() id: string) {
    const agent = await this.agentService.queryAgentById(id);
    return agent ? this.agentFormatter.toDto(agent) : null;
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: MutationCreateAgentOutput,
  })
  async createAgent(@Input() data: CreateAgentInput) {
    const agent = await this.domainErrorMapper.runMapped(() => this.agentService.createAgent(data));
    return this.agentFormatter.toDto(agent);
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: MutationUpdateAgentOutput,
  })
  async updateAgent(@Input() data: UpdateAgentInput) {
    const agent = await this.domainErrorMapper.runMapped(() => this.agentService.updateAgent(data));
    return agent ? this.agentFormatter.toDto(agent) : null;
  }

  @Mutation({
    input: MutationDeleteAgentInput,
    output: MutationDeleteAgentOutput,
  })
  async deleteAgent(@Input() id: string) {
    await this.agentService.deleteAgent(id);
  }
}
