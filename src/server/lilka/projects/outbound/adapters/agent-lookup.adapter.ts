import { Injectable } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentLookupContract } from '../../domain/contracts/agent-lookup.contract';

@Injectable()
export class AgentLookupAdapter implements AgentLookupContract {
  constructor(private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase) {}

  async findAgentById(id: string): Promise<{ id: string; scopeProjectId?: string | null } | null> {
    const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
    if (!agent) {
      return null;
    }
    return { id: agent.id, scopeProjectId: agent.scopeProjectId };
  }
}
