import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';

@Injectable()
export class QueryCommandByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
  ) {}

  async execute(id: string): Promise<CommandEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const command = await this.commandsRepository.findById(id);
      this.logger.info(`completed`);
      return command;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
