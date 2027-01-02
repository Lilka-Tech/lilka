import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueResourceName, isResourceNameTaken } from '@/server/shared/domain/resource-name-uniqueness';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { type TriggerCreateData, TriggerRepository } from '../repositories/trigger.repository';
import { assertTriggerConfiguration } from '../services/trigger-configuration';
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
      if (data.name !== undefined && (data.name === null || !data.name.trim())) throw new BadRequestException('Nome do trigger não pode ser vazio');
      assertTriggerConfiguration(data);
      await this.triggerScopePolicy.assertTargets(data.projectId, data);
      const existing = (await this.triggerRepository.findAllByProject(data.projectId)).map((trigger) => ({ id: trigger.id, name: trigger.name ?? '' }));
      const normalized = this.normalize(data);
      if (data.name === undefined) {
        const base = normalized.name!;
        for (let suffix = 2; isResourceNameTaken(normalized.name!, existing); suffix++) normalized.name = `${base} ${suffix}`;
      }
      assertUniqueResourceName('Trigger', normalized.name!, existing);
      const saved = await this.triggerRepository.create(normalized);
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
    if (type === 'eval-run-failed') return 'Eval failure trigger';
    if (type === 'idle') return 'Idle trigger';
    return 'File trigger';
  }
}
