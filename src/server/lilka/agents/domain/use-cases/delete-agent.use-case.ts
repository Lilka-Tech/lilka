import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting agent ${id}`);
    const agent = await this.agentsRepository.findByIdBare(id);
    if (!agent) {
      this.logger.warn(`Agent ${id} not found for deletion`);
      return;
    }
    await this.agentsRepository.deleteToolPermissionsByAgent(id);
    await this.agentsRepository.removeAgent(agent);
    this.logger.info(`Agent ${id} deleted successfully`);
  }
}
