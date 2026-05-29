import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandsByAgentIdUseCase {
  constructor(
    @InjectPinoLogger(QueryCommandsByAgentIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands with agent id ${agentId}`);

    const commands = await this.commandsRepository.findCommandsByAgentId(agentId);

    this.logger.info(`Commands queried for agent id ${agentId} count=${commands.length}`);

    return commands;
  }
}
