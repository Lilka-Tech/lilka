import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class CreateCommandUseCase {
  constructor(
    @InjectPinoLogger(CreateCommandUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Creating command with name ${data.name}`);

    const command = await this.commandsRepository.createCommand(data);

    this.logger.info(`Command with id ${command.id} created`);

    return command;
  }
}
