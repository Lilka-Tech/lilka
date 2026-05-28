import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class CreateAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const agent = await this.agentRepository.createAgent(data);

    this.logger.info(`Agent ${agent.id} created`);

    return agent;
  }
}
