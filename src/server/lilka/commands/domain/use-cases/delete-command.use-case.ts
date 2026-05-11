import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class DeleteCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(id: string): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${id}`);

    const command = await this.commandsRepository.deleteCommand(id);

    this.logger.info(`Command with id ${id} deleted`);

    return command;
  }
}
