import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandsRepository } from '../repositories/commands.repository';

@Injectable()
export class DeleteCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info({ id }, 'Deleting command');
    await this.commandsRepository.delete(id);
    this.eventPublisher.publish('command.deleted', id);
  }
}
