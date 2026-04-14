import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';

@Injectable()
export class QueryCommandByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
  ) {}

  async execute(id: string): Promise<CommandEntity | null> {
    this.logger.info({ id }, 'Fetching command by id');
    return this.commandsRepository.findById(id);
  }
}
