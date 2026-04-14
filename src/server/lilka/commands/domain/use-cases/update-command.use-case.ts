import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';
import type { CommandCreateData } from './create-command.use-case';
import { QueryCommandByIdUseCase } from './query-command-by-id.use-case';

export interface CommandUpdateData extends Partial<CommandCreateData> {
  id: string;
}

@Injectable()
export class UpdateCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
  ) {}

  async execute(data: CommandUpdateData): Promise<CommandEntity | null> {
    const { id, ...payload } = data;
    this.logger.info({ id }, 'Updating command');
    await this.commandsRepository.update(id, payload as Partial<CommandEntity>);
    const result = await this.queryCommandByIdUseCase.execute(id);
    if (result) this.eventPublisher.publish('command.updated', result);
    return result;
  }
}
