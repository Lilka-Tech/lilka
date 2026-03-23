import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateAgentInput,
  type ExecuteAgentInput,
  MutationCreateAgent,
  MutationDeleteAgent,
  MutationUpdateAgent,
  QueryAgentById,
  QueryAgents,
  SubscriptionOnAgentExecute,
  type UpdateAgentInput,
} from '@/server/modules/agents/inbound/dtos/agent.dtos';
import { AgentService } from '../../domain/services/agent.service';

@Router()
export class AgentRouter {
  constructor(private readonly agentService: AgentService) {}

  @Subscription({
    input: SubscriptionOnAgentExecute.input,
  })
  async *onExecute(@Input() input: ExecuteAgentInput) {
    yield* this.agentService.execute(input);
  }

  @Query({
    output: QueryAgents.output,
  })
  queryAgents() {
    return this.agentService.queryAgents();
  }

  @Query({
    input: QueryAgentById.input,
    output: QueryAgentById.output,
  })
  queryAgentById(
    @Input()
    id: string,
  ) {
    return this.agentService.queryAgentById(id);
  }

  @Mutation({
    input: MutationCreateAgent.input,
    output: MutationCreateAgent.output,
  })
  createAgent(
    @Input()
    data: CreateAgentInput,
  ) {
    return this.agentService.createAgent(data);
  }

  @Mutation({
    input: MutationUpdateAgent.input,
    output: MutationUpdateAgent.output,
  })
  updateAgent(
    @Input()
    data: UpdateAgentInput,
  ) {
    return this.agentService.updateAgent(data);
  }

  @Mutation({
    input: MutationDeleteAgent.input,
    output: MutationDeleteAgent.output,
  })
  deleteAgent(
    @Input()
    id: string,
  ) {
    return this.agentService.deleteAgent(id);
  }
}
