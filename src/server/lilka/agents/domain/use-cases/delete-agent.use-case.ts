import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const agent = await this.agentsRepository.findByIdBare(id);
      if (!agent) {
        this.logger.warn(`error=Agent ${id} not found for deletion`);
        return;
      }
      await this.agentsRepository.deleteToolPermissionsByAgent(id);
      await this.agentsRepository.removeAgent(agent);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
