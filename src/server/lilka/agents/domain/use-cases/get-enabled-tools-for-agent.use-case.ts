import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class GetEnabledToolsForAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(agentId: string): Promise<string[]> {
    this.logger.info(`input=${JSON.stringify({ agentId })}`);
    try {
      const toolIds = await this.agentsRepository.findEnabledToolIds(agentId);
      this.logger.info(`completed`);
      return toolIds;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
