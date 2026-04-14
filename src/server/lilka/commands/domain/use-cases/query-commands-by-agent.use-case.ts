import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';

@Injectable()
export class QueryCommandsByAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
  ) {}

  async execute(agentId: string): Promise<CommandEntity[]> {
    this.logger.info({ agentId }, 'Fetching commands for agent');
    return this.commandsRepository.findByAgentId(agentId);
  }
}
