import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

@Injectable()
export class ChangeTriggerStatusUseCase {
  constructor(
    @InjectPinoLogger(ChangeTriggerStatusUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
  ) {}

  async execute(id: string, isActive: boolean): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, isActive })}`);
    try {
      await this.triggerRepository.update({ id, isActive });
      const trigger = await this.queryTriggerByIdUseCase.execute(id);
      if (trigger) this.triggerRuntimeNotifier.notifyUpdated(trigger);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
