import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandsUseCase {
  constructor(
    @InjectPinoLogger(QueryCommandsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(projectId: string): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands for project ${projectId}`);

    const commands = await this.commandsRepository.findAllCommands(projectId);

    this.logger.info(`Commands queried count=${commands.length}`);

    return commands;
  }
}
