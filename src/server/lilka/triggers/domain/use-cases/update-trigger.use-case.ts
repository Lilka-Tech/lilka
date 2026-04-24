import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { TriggerUpdateData } from '../dtos/trigger.dto';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class UpdateTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const updated = await this.triggerRepository.update(data);
      if (!updated) return null;
      this.eventPublisher.publish('trigger.updated', updated);
      this.logger.info(`completed`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
