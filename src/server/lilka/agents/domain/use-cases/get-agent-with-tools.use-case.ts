import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class GetAgentWithToolsUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(agentId: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${JSON.stringify({ agentId })}`);
    try {
      const agent = await this.agentsRepository.findByIdWithTools(agentId);
      this.logger.info(`completed`);
      return agent;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
