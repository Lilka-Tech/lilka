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

  async execute(): Promise<CommandEntity[]> {
    this.logger.info('Querying commands');

    const commands = await this.commandsRepository.findAllCommands();

    this.logger.info(`Commands queried count=${commands.length}`);

    return commands;
  }
}
