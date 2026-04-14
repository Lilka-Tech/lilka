import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class QueryAgentsUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AgentEntity[]> {
    this.logger.info('Querying all agents');
    const agents = await this.agentsRepository.findAll();
    this.logger.info(`Found ${agents.length} agents`);
    return agents;
  }
}
