import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import { DeepPartial } from 'typeorm';
import { UUID } from 'node:crypto';

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const agent = await this.agentRepository.updateAgent(id, data);

    this.logger.info(`Agent with id ${id} updated`);

    return agent;
  }
}
