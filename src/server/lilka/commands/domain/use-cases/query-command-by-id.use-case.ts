import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryCommandByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(projectId: string, id: string): Promise<CommandEntity> {
    this.logger.info(`Querying command with id ${id}`);

    const command = await this.commandsRepository.findCommandById(projectId, id);

    this.logger.info(`Command with id ${id} found`);

    return command;
  }
}
