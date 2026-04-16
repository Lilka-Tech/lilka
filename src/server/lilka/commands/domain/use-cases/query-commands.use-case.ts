import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(): Promise<CommandEntity[]> {
    this.logger.info(`input=${JSON.stringify({})}`);
    try {
      const commands = await this.commandsRepository.findAll();
      this.logger.info(`completed`);
      return commands;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
