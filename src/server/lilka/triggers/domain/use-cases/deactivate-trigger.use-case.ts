import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

@Injectable()
export class DeactivateTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.triggerRepository.update({ id, isActive: false });
      const trigger = await this.queryTriggerByIdUseCase.execute(id);
      if (trigger) this.eventPublisher.publish('trigger.updated', trigger);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
