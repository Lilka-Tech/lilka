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
} from '@/server/modules/agents/inbound/dtos/agent.dtos';
import { AgentService } from '../../domain/services/agent.service';

@Router()
export class AgentRouter {
  constructor(private readonly agentService: AgentService) {}

  @Query({
    output: QueryAgentsOutput,
  })
  queryAgents() {
    return this.agentService.queryAgents();
  }

  @Query({
    input: QueryAgentByIdInput,
    output: QueryAgentByIdOutput,
  })
  queryAgentById(
    @Input()
    id: string,
  ) {
    return this.agentService.queryAgentById(id);
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: MutationCreateAgentOutput,
  })
  createAgent(
    @Input()
    data: CreateAgentInput,
  ) {
    return this.agentService.createAgent(data);
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: MutationUpdateAgentOutput,
  })
  updateAgent(
    @Input()
    data: UpdateAgentInput,
  ) {
    return this.agentService.updateAgent(data);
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
