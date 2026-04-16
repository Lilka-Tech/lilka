import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';
import type { CommandUpdateData } from '../types/command.type';
import { QueryCommandByIdUseCase } from './query-command-by-id.use-case';

export type { CommandUpdateData };

@Injectable()
export class UpdateCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
  ) {}

  async execute(data: CommandUpdateData): Promise<CommandEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const { id, ...payload } = data;
      await this.commandsRepository.update(id, payload as Partial<CommandEntity>);
      const result = await this.queryCommandByIdUseCase.execute(id);
      if (result) this.eventPublisher.publish('command.updated', result);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
