import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentsRepository } from '../repositories/agents.repository';

@Injectable()
export class GetEnabledToolsForAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(agentId: string): Promise<string[]> {
    this.logger.info(`Fetching enabled tool ids for agent ${agentId}`);
    const toolIds = await this.agentsRepository.findEnabledToolIds(agentId);
    this.logger.info(`Found ${toolIds.length} enabled tools for agent ${agentId}`);
    return toolIds;
  }
}
