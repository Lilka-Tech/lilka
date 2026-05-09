import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { UUID } from 'node:crypto';
import { AgentEntity } from '../entities/agent.entity';

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const deleted = await this.agentRepository.deleteAgent(id);

    this.logger.info(`Agent with id ${id} deleted`);

    return deleted;
  }
}
