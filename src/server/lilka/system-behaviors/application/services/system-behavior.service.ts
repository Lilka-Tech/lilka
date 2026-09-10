import { homedir } from 'node:os';
import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { behaviorSettingsRevision, migrateCompressionPrompt, resolveAgentlessConfig } from './behavior-prompt';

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

  async resolve(behaviorKey: SystemBehaviorKey, requestedProjectId?: string | null) {
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey];
    const projectId = await this.projectScope(requestedProjectId);
    const project = await this.find(behaviorKey, projectId);
    const enabled = project?.enabled ?? definition.defaultEnabled;
    const prompts = { ...definition.defaultPrompts, ...(project?.prompts ?? {}) };

    // Agent-less behaviors (context-compression, streaming-status) run a model directly from their
    // settings-row config. Their prompt is authoritative on the settings row: no backing agent exists.
    if (definition.kind === 'agent-less') {
      const config = resolveAgentlessConfig(behaviorKey, prompts);
      prompts.systemPrompt = config.systemPrompt;
      prompts.taskPrompt = config.taskPrompt;
      if (config.modelId) prompts.modelId = config.modelId;
      else delete prompts.modelId;
      // Backwards-compatible mirror for the legacy `prompt` field and the compression variant keys.
      prompts.prompt = config.systemPrompt;
      if (behaviorKey === 'context-compression') {
        prompts.conversation = prompts.preflight = prompts.toolCalls = config.systemPrompt;
      }
    }

    const operational = await this.operationalState(behaviorKey, projectId, enabled);
    return {
      ...definition,
      projectId: projectId ?? null,
      enabled,
      globalEnabled: true,
      hasOverride: Boolean(project),
      prompts,
      agentId: null as string | null,
      promptRevision: definition.kind === 'agent-less' ? behaviorSettingsRevision(project?.prompts ?? {}) : null,
      mode: prompts.mode === 'agent' ? ('agent' as const) : ('fixed' as const),
      customized: project?.customized ?? false,
      ...operational,
    };
  }

  async update(input: {
    behaviorKey: SystemBehaviorKey;
    projectId?: string | null;
    enabled?: boolean;
    prompts?: Record<string, string>;
    expectedRevision?: string;
    reason?: string;
  }) {
    if (!input.projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const projectId = await this.projectScope(input.projectId);
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey];
    const resolved = await this.resolve(input.behaviorKey, projectId);

    // Accept both the new `systemPrompt` field and the legacy `prompt` alias.
    const incoming = { ...(input.prompts ?? {}) };
    if (definition.kind === 'agent-less' && incoming.prompt !== undefined && incoming.systemPrompt === undefined) {
      incoming.systemPrompt = incoming.prompt;
    }
    const text = incoming.systemPrompt ?? incoming.prompt;
    // Activity messages may be saved with just a model (prompt falls back to the default),
    // so an empty prompt is permitted there; other agent-less behaviors require a non-empty prompt.
    const emptyAllowed = input.behaviorKey === 'streaming-status';
    if (text !== undefined && ((!text.trim() && !emptyAllowed) || text.length > 100_000)) throw new BadRequestException('INVALID_BEHAVIOR_PROMPT');

    await runSerializedTransaction(this.repository.manager.connection, async (manager) => {
      const repository = manager.getRepository(SystemBehaviorSettingEntity);
      const current = await repository.findOne({ where: { behaviorKey: input.behaviorKey, projectId } });

      // Optimistic concurrency against the settings-row revision (no agent involved). The check
      // covers the whole prompts blob so concurrent edits to phrase fields (streaming-status) are
      // also detected, and applies whenever the caller supplies a revision and the write changes
      // anything.
      if (definition.kind === 'agent-less' && input.expectedRevision) {
        const currentRevision = behaviorSettingsRevision(current?.prompts ?? {});
        const nextPrompts = { ...(current?.prompts ?? {}), ...incoming };
        const changing = JSON.stringify(current?.prompts ?? {}) !== JSON.stringify(nextPrompts);
        if (changing && currentRevision !== input.expectedRevision) throw new ConflictException('BEHAVIOR_PROMPT_REVISION_CONFLICT');
      }

      const prompts = { ...(current?.prompts ?? {}), ...incoming };
      // Never persist the legacy mirror keys; the systemPrompt field is authoritative.
      if (definition.kind === 'agent-less') {
        delete prompts.prompt;
        for (const key of ['conversation', 'preflight', 'toolCalls']) delete prompts[key];
      }

      await repository.save(
        repository.create({
          ...current,
          behaviorKey: input.behaviorKey,
          projectId,
          enabled: input.enabled ?? current?.enabled ?? resolved.enabled,
          prompts,
          defaultVersion: definition.defaultVersion,
          customized: true,
        }),
      );
    });
    return this.resolve(input.behaviorKey, projectId);
  }

  async restore(behaviorKey: SystemBehaviorKey, projectId?: string | null, expectedRevision?: string) {
    if (!projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey];
    return this.update({
      behaviorKey,
      projectId,
      enabled: definition.defaultEnabled,
      prompts: { ...definition.defaultPrompts, mode: 'fixed' },
      expectedRevision,
    });
  }

  /**
   * Enable/disable and optionally reschedule the seeded trigger backing an agency behavior
   * (conversation-title, memory-extraction, self-improvement, chronicle). Structural edits to
   * the agency itself happen in the Workshop; the Behaviors hub only touches the trigger.
   */
  async updateTrigger(input: { behaviorKey: SystemBehaviorKey; projectId: string; isActive?: boolean; cronExpression?: string | null }) {
    if (!input.projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey];
    if (definition.kind !== 'agency-backed') throw new BadRequestException('BEHAVIOR_NOT_AGENCY_BACKED');
    const projectId = await this.projectScope(input.projectId);
    if (!this.triggers) throw new BadRequestException('BEHAVIOR_TRIGGER_UNAVAILABLE');
    const triggers = await this.matchingTriggers(input.behaviorKey, projectId);
    if (!triggers.length) throw new BadRequestException('BEHAVIOR_TRIGGER_NOT_FOUND');
    for (const trigger of triggers) {
      if (input.isActive !== undefined) trigger.isActive = input.isActive;
      if (input.cronExpression !== undefined && trigger.type === TriggerType.CRON) trigger.cronExpression = input.cronExpression ?? null;
      await this.triggers.save(trigger);
      this.runtime?.notifyUpdated(trigger);
    }
    return this.resolve(input.behaviorKey, projectId);
  }

  async compressionPromptAlternatives(
    projectId: string,
  ): Promise<{ selectedVariant: string | null; alternatives: Array<{ key: string; label: string; prompt: string }> }> {
    if (!projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    await this.projectScope(projectId);
    const manager = this.repository.manager;
    const exists = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='behavior_legacy_backup'");
    if (!exists.length) return { selectedVariant: null, alternatives: [] };
    const backups: Array<{ data: string }> = await manager.query('SELECT data FROM behavior_legacy_backup WHERE migrationId = ?', [
      '20260908-project-owned-behaviors-v1',
    ]);
    if (!backups.length) return { selectedVariant: null, alternatives: [] };
    const rows = JSON.parse(backups[0].data) as Array<{ projectId: string | null; behaviorKey: string; prompts: string }>;
    const global = rows.filter((row) => row.behaviorKey === 'context-compression' && !row.projectId).at(-1);
    const local = rows.find((row) => row.behaviorKey === 'context-compression' && row.projectId === projectId);
    if (!global && !local) return { selectedVariant: null, alternatives: [] };
    const effective = {
      ...SYSTEM_BEHAVIOR_DEFINITIONS['context-compression'].defaultPrompts,
      ...JSON.parse(global?.prompts ?? '{}'),
      ...JSON.parse(local?.prompts ?? '{}'),
    };
    const migrated = migrateCompressionPrompt(effective);
    const labels: Record<string, string> = { conversation: 'Conversation', preflight: 'Context preparation', toolCalls: 'Tool history' };
    const alternatives = Object.entries(migrated.alternatives).map(([key, prompt]) => ({ key, label: labels[key] ?? key, prompt }));
    return { selectedVariant: alternatives.find((item) => item.prompt === migrated.prompt)?.label ?? null, alternatives };
  }

  private async projectScope(projectId?: string | null): Promise<string> {
    const projects = this.repository.manager.getRepository(ProjectEntity);
    const project = await projects.findOne({ where: projectId ? { id: projectId } : { localFolderPath: homedir() } });
    if (!project) throw new BadRequestException('BEHAVIOR_PROJECT_NOT_FOUND');
    return project.id;
  }

  private systemAgencyName(key: SystemBehaviorKey): string | null {
    return SYSTEM_BEHAVIOR_DEFINITIONS[key].agencyName ?? null;
  }

  private async matchingTriggers(key: SystemBehaviorKey, projectId?: string | null): Promise<TriggerEntity[]> {
    const agencyName = this.systemAgencyName(key);
    if (!agencyName || !this.agencies || !this.triggers) return [];
    const agencies = await this.agencies.find({ where: (projectId ? { name: agencyName, projectId } : { name: agencyName }) as never });
    if (!agencies.length) return [];
    return this.triggers.find({
      where: {
        agencyId: In(agencies.map((agency) => agency.id)),
        ...(projectId ? { projectId } : {}),
      },
    });
  }

  private async operationalState(key: SystemBehaviorKey, projectId: string | null, enabled: boolean) {
    // Agent-less behaviors (compression, streaming) have no backing agency/trigger. Their health is
    // simply whether they are enabled — never report them as blocked for missing triggers.
    if (SYSTEM_BEHAVIOR_DEFINITIONS[key].kind === 'agent-less') {
      return {
        configuredTriggerCount: 0,
        activeTriggerCount: 0,
        triggerCron: null as string | null,
        triggerActive: enabled,
        blockedReason: enabled ? null : 'Behavior disabled',
      };
    }
    const triggers = await this.matchingTriggers(key, projectId);
    const activeTriggerCount = triggers.filter((trigger) => trigger.isActive).length;
    const cronTrigger = triggers.find((trigger) => trigger.type === TriggerType.CRON);
    return {
      configuredTriggerCount: triggers.length,
      activeTriggerCount,
      triggerCron: cronTrigger?.cronExpression ?? null,
      triggerActive: activeTriggerCount > 0,
      blockedReason: !enabled
        ? 'Behavior disabled'
        : triggers.length === 0
          ? 'No configured triggers'
          : activeTriggerCount === 0
            ? 'All triggers are paused'
            : null,
    };
  }

  private find(behaviorKey: SystemBehaviorKey, projectId: string | null) {
    return this.repository.findOne({ where: { behaviorKey, projectId: projectId ?? IsNull() } as never });
  }
}
