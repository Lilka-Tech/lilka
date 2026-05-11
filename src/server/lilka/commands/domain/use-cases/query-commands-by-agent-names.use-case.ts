import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandsByAgentNamesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(agentNames: string[]): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands with ${agentNames.length} agent names`);

    const commands = await this.commandsRepository.findCommandsByAgentNames(agentNames);

    this.logger.info(`Commands queried for agent names count=${commands.length}`);

    return commands;
  }
}
