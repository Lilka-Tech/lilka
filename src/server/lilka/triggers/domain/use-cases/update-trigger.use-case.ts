import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository, type TriggerUpdateData } from '../repositories/trigger.repository';
import { assertTriggerConfiguration, clearedTriggerFields } from '../services/trigger-configuration';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';

@Injectable()
export class UpdateTriggerUseCase {
  constructor(
    @InjectPinoLogger(UpdateTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
  ) {}

  async execute(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const current = await this.triggerRepository.findByProjectAndId(data.projectId, data.id);
      if (!current) return null;
      if (current.historySettingId) throw new BadRequestException('Manage this automation in Chronicles and Computer History settings');
      if (data.name !== undefined && (data.name === null || !data.name.trim())) throw new BadRequestException('Nome do trigger não pode ser vazio');
      if (data.name !== undefined) {
        const existing = (await this.triggerRepository.findAllByProject(data.projectId)).map((trigger) => ({ id: trigger.id, name: trigger.name ?? '' }));
        assertUniqueResourceName('Trigger', data.name!, existing, data.id);
      }
      const cleanPatch = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
      const transitioned = data.type && data.type !== current.type ? clearedTriggerFields(data.type) : {};
      const effective = { ...current, ...cleanPatch, ...transitioned };
      assertTriggerConfiguration(effective);
      await this.triggerScopePolicy.assertTargets(data.projectId, {
        agencyId: effective.agencyId ?? undefined,
        agentId: effective.agentId ?? undefined,
        conversationId: effective.conversationId ?? undefined,
        sourceAgencyId: effective.sourceAgencyId ?? undefined,
      });
      const updated = await this.triggerRepository.update({ ...data, ...transitioned, ...(data.name !== undefined ? { name: data.name!.trim() } : {}) });
      if (!updated) return null;
      this.triggerRuntimeNotifier.notifyUpdated(updated);
      this.logger.debug(`completed`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
