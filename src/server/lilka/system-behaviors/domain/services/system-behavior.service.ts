import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '../system-behavior';
import { SystemBehaviorSettingEntity } from '../entities/system-behavior-setting.entity';

@Injectable()
export class SystemBehaviorService {
  constructor(@InjectRepository(SystemBehaviorSettingEntity) private readonly repository: Repository<SystemBehaviorSettingEntity>) {}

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
    return {
      ...definition,
      projectId: projectId ?? null,
      enabled,
      globalEnabled,
      hasOverride: Boolean(project),
      prompts: { ...definition.defaultPrompts, ...(global?.prompts ?? {}), ...(project?.prompts ?? {}) },
      customized: selected?.customized ?? false,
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
      return this.resolve(input.behaviorKey, projectId || undefined);
    }
    await this.repository.save(this.repository.create(values));
    return this.resolve(input.behaviorKey, projectId || undefined);
  }

  async restore(behaviorKey: SystemBehaviorKey, projectId?: string | null) {
    const current = await this.find(behaviorKey, projectId ?? null);
    if (current) await this.repository.delete(current.id);
    return this.resolve(behaviorKey, projectId ?? undefined);
  }

  private find(behaviorKey: SystemBehaviorKey, projectId: string | null) {
    return this.repository.findOne({ where: { behaviorKey, projectId: projectId ?? IsNull() } as never });
  }
}
