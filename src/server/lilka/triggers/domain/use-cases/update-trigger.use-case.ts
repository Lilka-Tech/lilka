import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository, type TriggerUpdateData } from '../repositories/trigger.repository';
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
      await this.triggerScopePolicy.assertTargets(data.projectId, {
        agencyId: data.agencyId === undefined ? (current.agencyId ?? undefined) : (data.agencyId ?? undefined),
        agentId: data.agentId === undefined ? (current.agentId ?? undefined) : (data.agentId ?? undefined),
        conversationId: data.conversationId === undefined ? (current.conversationId ?? undefined) : (data.conversationId ?? undefined),
        sourceAgencyId: data.sourceAgencyId === undefined ? (current.sourceAgencyId ?? undefined) : (data.sourceAgencyId ?? undefined),
      });
      const updated = await this.triggerRepository.update(data);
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
