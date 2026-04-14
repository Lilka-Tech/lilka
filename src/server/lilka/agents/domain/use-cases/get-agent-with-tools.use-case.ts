import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class GetAgentWithToolsUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(agentId: string): Promise<AgentEntity | null> {
    this.logger.info(`Fetching agent with tools ${agentId}`);
    const agent = await this.agentsRepository.findByIdWithTools(agentId);
    this.logger.info(
      agent ? `Fetched agent with tools ${agentId}` : `Agent ${agentId} not found`,
    );
    return agent;
  }
}
