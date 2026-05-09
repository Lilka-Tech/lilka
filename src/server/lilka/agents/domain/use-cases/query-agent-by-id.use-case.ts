import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentPermissionRepository, type AgentWithPermissions } from '../repositories/agent-permission.repository';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly agentPermissionRepository: AgentPermissionRepository,
  ) {}

  async execute(id: string): Promise<AgentWithPermissions | null> {
    this.logger.info(`Querying agent with id ${id}`);

    const agent = await this.agentRepository.findById(id);
    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      return null;
    }

    const [result] = await this.agentPermissionRepository.hydratePermissions([agent]);

    this.logger.info(`Agent with id ${id} found`);

    return result;
  }
}
