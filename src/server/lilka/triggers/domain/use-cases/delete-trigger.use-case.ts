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
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const trigger = await this.triggerRepository.remove(id);
      if (!trigger) return null;
      this.eventPublisher.publish('trigger.deleted', trigger);
      this.logger.info(`completed`);
      return trigger;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
