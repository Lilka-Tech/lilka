import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentsUseCase {
  constructor(
    @InjectPinoLogger(QueryAgentsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(projectId?: UUID): Promise<AgentEntity[]> {
    if (projectId) {
      this.logger.info(`Querying agents for project ${projectId}`);
      const agents = await this.agentRepository.findByProjectId(projectId);
      this.logger.info(`Found ${agents.length} agents for project`);
      return agents;
    }

    this.logger.info('Querying agents');
    const agents = await this.agentRepository.findAllAgents();
    this.logger.info(`Found ${agents.length} agents`);
    return agents;
  }
}
