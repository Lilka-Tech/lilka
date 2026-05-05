import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerWatcherNotifierContract } from '../contracts/trigger-watcher-notifier.contract';
import type { TriggerUpdateData } from '../dtos/trigger.dto';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class UpdateTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerWatcherNotifier: TriggerWatcherNotifierContract,
  ) {}

  async execute(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const updated = await this.triggerRepository.update(data);
      if (!updated) return null;
      this.triggerWatcherNotifier.notifyUpdated(updated);
      this.logger.info(`completed`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
