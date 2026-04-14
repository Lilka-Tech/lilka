import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class DeleteTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(id: string): Promise<TriggerEntity | null> {
    this.logger.info({ id }, 'Deleting trigger');
    const trigger = await this.triggerRepository.remove(id);
    if (!trigger) return null;
    this.eventPublisher.publish('trigger.deleted', trigger);
    return trigger;
  }
}
