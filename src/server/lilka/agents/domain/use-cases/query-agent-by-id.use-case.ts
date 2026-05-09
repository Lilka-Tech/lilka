import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentEntity } from '../entities/agent.entity';
import { UUID } from 'node:crypto';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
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
