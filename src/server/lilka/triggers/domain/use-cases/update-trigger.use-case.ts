import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository, type TriggerUpdateData } from '../repositories/trigger.repository';

@Injectable()
export class UpdateTriggerUseCase {
  constructor(
    @InjectPinoLogger(UpdateTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
  ) {}

  async execute(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const updated = await this.triggerRepository.update(data);
      if (!updated) return null;
      this.triggerRuntimeNotifier.notifyUpdated(updated);
      this.logger.info(`completed`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
