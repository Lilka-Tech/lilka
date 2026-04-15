import { Injectable } from '@nestjs/common';
import { AgentEntity } from '../entities/agent.entity';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class AgentRelationsService {
  constructor(private readonly agentsRepository: AgentsRepository) {}

  async getAgentWithTools(agentId: string): Promise<AgentEntity | null> {
    return this.agentsRepository.findByIdWithTools(agentId);
  }

  async getEnabledToolsForAgent(agentId: string): Promise<string[]> {
    return this.agentsRepository.findEnabledToolIds(agentId);
  }
}
