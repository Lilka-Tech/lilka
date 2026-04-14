import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';

@Injectable()
export class QueryCommandsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
  ) {}

  async execute(): Promise<CommandEntity[]> {
    this.logger.info('Fetching all commands');
    return this.commandsRepository.findAll();
  }
}
