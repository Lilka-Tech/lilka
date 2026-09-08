import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';

@Injectable()
export class SystemBehaviorService {
  constructor(
    @InjectRepository(SystemBehaviorSettingEntity) private readonly repository: Repository<SystemBehaviorSettingEntity>,
    @Optional() @InjectRepository(TriggerEntity) private readonly triggers?: Repository<TriggerEntity>,
    @Optional() @InjectRepository(AgencyEntity) private readonly agencies?: Repository<AgencyEntity>,
    @Optional() private readonly runtime?: TriggerRuntimeNotifierContract,
  ) {}

  async list(projectId?: string | null) {
    return Promise.all(Object.keys(SYSTEM_BEHAVIOR_DEFINITIONS).map((key) => this.resolve(key as SystemBehaviorKey, projectId)));
  }

  async resolve(behaviorKey: SystemBehaviorKey, projectId?: string | null) {
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey];
    const global = await this.find(behaviorKey, null);
    const project = projectId ? await this.find(behaviorKey, projectId) : null;
    const globalEnabled = global?.enabled ?? definition.defaultEnabled;
    const selected = project ?? global;
    const enabled = behaviorKey === 'context-compression' && !globalEnabled ? false : (selected?.enabled ?? definition.defaultEnabled);
    const operational = await this.operationalState(behaviorKey, projectId ?? null, enabled);
    return {
      ...definition,
      projectId: projectId ?? null,
      enabled,
      globalEnabled,
      hasOverride: Boolean(project),
      prompts: { ...definition.defaultPrompts, ...(global?.prompts ?? {}), ...(project?.prompts ?? {}) },
      customized: selected?.customized ?? false,
      ...operational,
    };
  }

  async update(input: { behaviorKey: SystemBehaviorKey; projectId?: string | null; enabled?: boolean; prompts?: Record<string, string> }) {
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey];
    const projectId = input.projectId ?? null;
    const current = await this.find(input.behaviorKey, projectId);
    const inherited = await this.resolve(input.behaviorKey, projectId || undefined);
    const values = {
      behaviorKey: input.behaviorKey,
      projectId,
      enabled: input.enabled ?? current?.enabled ?? inherited.enabled,
      prompts: input.prompts ?? current?.prompts ?? inherited.prompts,
      defaultVersion: definition.defaultVersion,
      customized: true,
    };
    if (current) {
      await this.repository.update(current.id, values);
    } else {
      await this.repository.save(this.repository.create(values));
    }
    if (input.enabled === false) await this.pauseSystemTriggers(input.behaviorKey, projectId);
    return this.resolve(input.behaviorKey, projectId || undefined);
  }

  async restore(behaviorKey: SystemBehaviorKey, projectId?: string | null) {
    const current = await this.find(behaviorKey, projectId ?? null);
    if (current) await this.repository.delete(current.id);
    const resolved = await this.resolve(behaviorKey, projectId ?? undefined);
    if (!resolved.enabled) await this.pauseSystemTriggers(behaviorKey, projectId);
    return this.resolve(behaviorKey, projectId ?? undefined);
  }

  private systemAgencyName(key: SystemBehaviorKey): string | null {
    if (key === 'memory-extraction') return 'Memory Extraction';
    if (key === 'self-improvement') return 'Self Improvement';
    return null;
  }

  private async matchingTriggers(key: SystemBehaviorKey, projectId?: string | null): Promise<TriggerEntity[]> {
    const agencyName = this.systemAgencyName(key);
    if (!agencyName || !this.agencies || !this.triggers) return [];
    const agencies = await this.agencies.find({ where: (projectId ? { name: agencyName, projectId } : { name: agencyName }) as never });
    if (!agencies.length) return [];
    return this.triggers.find({
      where: {
        agencyId: In(agencies.map((agency) => agency.id)),
        type: TriggerType.CRON,
        ...(projectId ? { projectId } : {}),
      },
    });
  }

  private async operationalState(key: SystemBehaviorKey, projectId: string | null, enabled: boolean) {
    const triggers = await this.matchingTriggers(key, projectId);
    const activeTriggerCount = triggers.filter((trigger) => trigger.isActive).length;
    return {
      configuredTriggerCount: triggers.length,
      activeTriggerCount,
      blockedReason: !enabled
        ? 'Comportamento desabilitado'
        : triggers.length === 0
          ? 'Nenhum trigger configurado'
          : activeTriggerCount === 0
            ? 'Todos os triggers estão pausados'
            : null,
    };
  }

  private async pauseSystemTriggers(key: SystemBehaviorKey, projectId?: string | null): Promise<void> {
    const repository = this.triggers;
    if (!repository) return;
    const triggers = (await this.matchingTriggers(key, projectId)).filter((trigger) => trigger.isActive);
    for (const trigger of triggers) {
      trigger.isActive = false;
      await repository.save(trigger);
      this.runtime?.notifyUpdated(trigger);
    }
  }

  private find(behaviorKey: SystemBehaviorKey, projectId: string | null) {
    return this.repository.findOne({ where: { behaviorKey, projectId: projectId ?? IsNull() } as never });
  }
}
