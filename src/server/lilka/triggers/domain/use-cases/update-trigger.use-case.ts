import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';
import type { TriggerUpdateData } from '../types/trigger-update-data.type';

@Injectable()
export class UpdateTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.info({ id: data.id }, 'Updating trigger');
    const updated = await this.triggerRepository.update(data);
    if (!updated) return null;
    this.eventPublisher.publish('trigger.updated', updated);
    return updated;
  }
}
