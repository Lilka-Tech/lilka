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
} from '@/server/modules/lilka/agents/inbound/dtos/agent.dtos';
import { AgentService } from '../../domain/services/agent.service';
import { toAgentDto, toAgentDtoList } from '../../domain/mappers/agent.mapper';

@Router()
export class AgentRouter {
  constructor(private readonly agentService: AgentService) {}

  @Query({
    output: QueryAgentsOutput,
  })
  async queryAgents() {
    const agents = await this.agentService.queryAgents();
    return toAgentDtoList(agents);
  }

  @Query({
    input: QueryAgentByIdInput,
    output: QueryAgentByIdOutput,
  })
  async queryAgentById(
    @Input()
    id: string,
  ) {
    const agent = await this.agentService.queryAgentById(id);
    return agent ? toAgentDto(agent) : null;
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: MutationCreateAgentOutput,
  })
  async createAgent(
    @Input()
    data: CreateAgentInput,
  ) {
    const agent = await this.agentService.createAgent(data);
    return toAgentDto(agent);
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: MutationUpdateAgentOutput,
  })
  async updateAgent(
    @Input()
    data: UpdateAgentInput,
  ) {
    const agent = await this.agentService.updateAgent(data);
    return agent ? toAgentDto(agent) : null;
  }

  @Mutation({
    input: MutationDeleteAgentInput,
    output: MutationDeleteAgentOutput,
  })
  deleteAgent(
    @Input()
    id: string,
  ) {
    return this.agentService.deleteAgent(id);
  }
}
