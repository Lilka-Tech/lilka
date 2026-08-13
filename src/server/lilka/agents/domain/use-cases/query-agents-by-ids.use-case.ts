import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentsByIdsUseCase {
  constructor(
    @InjectPinoLogger(QueryAgentsByIdsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(ids: UUID[]): Promise<AgentEntity[]> {
    if (ids.length === 0) return [];

    this.logger.info(`Querying ${ids.length} agents by ids`);
    const agents = await this.agentRepository.findAgentsByIds(ids);
    this.logger.info(`Found ${agents.length} agents by ids`);
    return agents;
  }
}
