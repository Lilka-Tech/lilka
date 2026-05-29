import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgentUseCase.name)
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
