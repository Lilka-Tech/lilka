import { Injectable } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { AgentLookupContract } from '../../domain/contracts/agent-lookup.contract';

@Injectable()
export class AgentLookupAdapter implements AgentLookupContract {
  constructor(private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase) {}

  async findAgentById(id: string): Promise<{ id: string } | null> {
    const [agent, error] = await this.queryAgentByIdUseCase.execute(id);
    if (error || !agent) {
      return null;
    }
    return { id: agent.id };
  }
}
