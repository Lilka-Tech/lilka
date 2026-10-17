import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { assertTriggerConfiguration } from '../services/trigger-configuration';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

@Injectable()
export class ChangeTriggerStatusUseCase {
  constructor(
    @InjectPinoLogger(ChangeTriggerStatusUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
  ) {}

  async execute(projectId: string, id: string, isActive: boolean): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ projectId, id, isActive })}`);
    try {
      const managed = await this.queryTriggerByIdUseCase.execute(projectId, id);
      if (managed?.historySettingId) throw new BadRequestException('Manage this automation in Chronicles and Computer History settings');
      if (isActive) {
        const current = await this.queryTriggerByIdUseCase.execute(projectId, id);
        if (!current) return;
        assertTriggerConfiguration(current);
        await this.triggerScopePolicy.assertRunnable(current);
      }
      await this.triggerRepository.update({ projectId, id, isActive });
      const trigger = await this.queryTriggerByIdUseCase.execute(projectId, id);
      if (trigger) this.triggerRuntimeNotifier.notifyUpdated(trigger);
      this.logger.debug(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
