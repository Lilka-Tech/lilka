import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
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
