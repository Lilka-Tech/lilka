import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentEntity } from '../entities/agent.entity';

@Injectable()
export class QueryAgentsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(): Promise<AgentEntity[]> {
    this.logger.info('Querying agents');

    const agents = await this.agentRepository.findAllAgents();

    this.logger.info(`Found ${agents.length} agents`);

    return agents;
  }
}
