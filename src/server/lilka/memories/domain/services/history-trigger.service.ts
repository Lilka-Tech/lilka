import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistoryService } from './history.service';
import { HistoryCurationService } from './history-curation.service';
import { scheduledReassessment } from './scheduled-reassessment';

@Injectable()
export class HistoryTriggerService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly history: HistoryService,
    private readonly modules: ModuleRef,
  ) {}

  async describe(projectId?: string) {
    const setting = await this.history.setting(projectId);
    const personal = projectId ? await this.history.setting() : setting;
    const linkedRules = projectId ? personal.rules.filter((rule) => rule.authorized && rule.projectId === projectId) : [];
    const memoryEnabled = personal.policy.enabled && (!projectId || linkedRules.length > 0);
    const reassessmentPending = !!(await scheduledReassessment(this.db, setting, personal));
    const trigger = await this.db.getRepository(TriggerEntity).findOneBy({ historySettingId: setting.id });
    return {
      triggerId: trigger?.id ?? null,
      active: !!trigger?.isActive,
      memoryEnabled,
      chroniclesEnabled: setting.chroniclesEnabled,
      canProcess: memoryEnabled || setting.chroniclesEnabled || reassessmentPending,
      reassessmentPending,
      frequencyMinutes: setting.policy.curationMinutes,
      linkedRules,
    };
  }

  async sync(): Promise<void> {
    const principal = await this.history.principal();
    const settings = await this.db.getRepository(HistorySettingEntity).find({ where: { principalId: principal } });
    const personal = settings.find((setting) => setting.scopeType === 'user');
    for (const setting of settings) {
      const linked = personal?.policy.enabled && personal.rules.some((rule) => rule.authorized && rule.projectId === setting.scopeId);
      const reassessmentPending = personal ? !!(await scheduledReassessment(this.db, setting, personal)) : false;
      const enabled = Boolean(setting.policy.enabled || setting.chroniclesEnabled || linked || reassessmentPending);
      const trigger = await runSerializedTransaction(this.db, async (manager) => {
        const repo = manager.getRepository(TriggerEntity);
        const current = await repo.findOneBy({ historySettingId: setting.id });
        return repo.save(
          repo.create({
            ...current,
            id: setting.id,
            historySettingId: setting.id,
            name: `Curadoria de memória · ${setting.scopeType === 'user' ? 'pessoal' : 'projeto'}`,
            projectId: setting.scopeType === 'project' ? setting.scopeId : null,
            type: TriggerType.CRON,
            cronExpression: '* * * * *',
            timezone: 'UTC',
            isActive: enabled,
            agencyId: null,
            agentId: null,
            conversationId: null,
            runOnce: false,
          }),
        );
      });
      this.modules.get(TriggerRuntimeNotifierContract, { strict: false }).notifyUpdated(trigger);
    }
  }

  async assertRunnable(trigger: TriggerEntity): Promise<HistorySettingEntity> {
    if (!trigger.historySettingId || trigger.type !== TriggerType.CRON) throw new Error('Invalid managed history trigger');
    const setting = await this.db.getRepository(HistorySettingEntity).findOneBy({ id: trigger.historySettingId });
    if (
      !setting ||
      setting.principalId !== (await this.history.principal()) ||
      trigger.id !== setting.id ||
      trigger.projectId !== (setting.scopeType === 'project' ? setting.scopeId : null)
    )
      throw new Error('History trigger owner is not active');
    if (setting.scopeType === 'project') await this.history.assertProject(setting.scopeId, setting.principalId);
    const personal = await this.history.setting();
    const linked = personal.policy.enabled && personal.rules.some((rule) => rule.authorized && rule.projectId === setting.scopeId);
    if (!(setting.policy.enabled || setting.chroniclesEnabled || linked || (await scheduledReassessment(this.db, setting, personal))))
      throw new Error('History automation disabled');
    return setting;
  }

  async fire(trigger: TriggerEntity): Promise<void> {
    const setting = await this.assertRunnable(trigger);
    const since = setting.lastProcessedAt ?? setting.enabledAfter;
    if (Date.now() - since.getTime() < setting.policy.curationMinutes * 60_000) return;
    try {
      await this.modules.get(HistoryCurationService, { strict: false }).runScheduled(setting.scopeType === 'project' ? setting.scopeId : undefined);
    } finally {
      await this.sync();
    }
  }
}
