import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Querying agent ${id}`);
    const agent = await this.agentsRepository.findById(id);
    this.logger.info(agent ? `Found agent ${agent.name}` : `Agent ${id} not found`);
    return agent;
  }
}
