import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class DeleteTriggerUseCase {
  constructor(
    @InjectPinoLogger(DeleteTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
  ) {}

  async execute(projectId: string, id: string): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ projectId, id })}`);
    try {
      const current = await this.triggerRepository.findByProjectAndId(projectId, id);
      if (current?.historySettingId) throw new BadRequestException('Disable this automation in Chronicles and Computer History settings');
      if (current?.behaviorKey) throw new BadRequestException('This trigger is managed in the Behaviors hub');
      const trigger = await this.triggerRepository.remove(projectId, id);
      if (!trigger) return null;
      this.triggerRuntimeNotifier.notifyDeleted(trigger);
      this.logger.debug(`completed`);
      return trigger;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
