import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const agent = await this.agentsRepository.findById(id);
      this.logger.info(`completed`);
      return agent;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
