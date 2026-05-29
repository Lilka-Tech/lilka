import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentsUseCase {
  constructor(
    @InjectPinoLogger(QueryAgentsUseCase.name)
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
