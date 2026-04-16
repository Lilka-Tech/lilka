import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandsByAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`input=${JSON.stringify({ agentId })}`);
    try {
      const commands = await this.commandsRepository.findByAgentId(agentId);
      this.logger.info(`completed`);
      return commands;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
