import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerWatcherNotifierContract } from '../contracts/trigger-watcher-notifier.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

@Injectable()
export class ChangeTriggerStatusUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerWatcherNotifier: TriggerWatcherNotifierContract,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
  ) {}

  async execute(id: string, isActive: boolean): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, isActive })}`);
    try {
      await this.triggerRepository.update({ id, isActive });
      const trigger = await this.queryTriggerByIdUseCase.execute(id);
      if (trigger) this.triggerWatcherNotifier.notifyUpdated(trigger);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
