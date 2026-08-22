import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { type TriggerCreateData, TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';

@Injectable()
export class CreateTriggerUseCase {
  constructor(
    @InjectPinoLogger(CreateTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
  ) {}

  async execute(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.debug(`input=${JSON.stringify({ type: data.type, agencyId: data.agencyId })}`);
    try {
      await this.triggerScopePolicy.assertTargets(data.projectId, data);
      const saved = await this.triggerRepository.create(this.normalize(data));
      this.triggerRuntimeNotifier.notifyCreated(saved);
      this.logger.debug(`completed`);
      return saved;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private normalize(data: TriggerCreateData): TriggerCreateData {
    const name = data.name?.trim() || this.defaultName(data.type);
    return { ...data, name };
  }

  private defaultName(type: TriggerCreateData['type']): string {
    if (type === 'cron') return 'Cron trigger';
    return 'File trigger';
  }
}
