import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class DeleteCommandUseCase {
  constructor(
    @InjectPinoLogger(DeleteCommandUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(projectId: string, id: string): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${id}`);

    const command = await this.commandsRepository.deleteCommand(projectId, id);

    this.logger.info(`Command with id ${id} deleted`);

    return command;
  }
}
