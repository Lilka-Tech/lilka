import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryAgentByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Querying agent with id ${id}`);

    const agent = await this.agentRepository.findAgentById(id);

    this.logger.info(`Agent with id ${id} found`);

    return agent;
  }
}
