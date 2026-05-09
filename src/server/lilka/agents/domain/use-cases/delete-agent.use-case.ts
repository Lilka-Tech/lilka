import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentPermissionRepository } from '../repositories/agent-permission.repository';

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly agentPermissionRepository: AgentPermissionRepository,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.agentRepository.findByIdBare(id);
    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      return;
    }

    await this.agentPermissionRepository.deleteToolPermissionsByAgent(id);
    await this.agentPermissionRepository.deleteMcpPermissionsByAgent(id);
    await this.agentRepository.remove(agent);

    this.logger.info(`Agent with id ${id} deleted`);
  }
}
