import { homedir } from 'node:os';
import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { behaviorAgentId, migrateCompressionPrompt, promptRevision, STATUS_AGENT_PROMPT } from './behavior-prompt';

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
    // Context compression is still backed by a project helper agent (prompt lives on the agent).
    // Activity messages (streaming-status) are configured inline with a model + prompt only.
    const agent = behaviorKey === 'context-compression' ? await this.ensureAgent(behaviorKey, projectId, prompts) : null;
    if (behaviorKey === 'context-compression' && agent) {
      prompts.prompt = agent.systemPrompt!;
      prompts.conversation = prompts.preflight = prompts.toolCalls = agent.systemPrompt!;
    }
    const operational = await this.operationalState(behaviorKey, projectId, enabled);
    return {
      ...definition,
      projectId: projectId ?? null,
      enabled,
      globalEnabled: true,
      hasOverride: Boolean(project),
      prompts,
      agentId: agent?.id ?? null,
      promptRevision: agent ? promptRevision(agent.systemPrompt ?? '') : null,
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
    const resolved = await this.resolve(input.behaviorKey, projectId);
    const text = input.prompts?.prompt;
    // Activity messages may be saved with just a model (prompt falls back to the default),
    // so an empty prompt is permitted there; other behaviors require a non-empty prompt.
    const emptyAllowed = input.behaviorKey === 'streaming-status';
    if (text !== undefined && ((!text.trim() && !emptyAllowed) || text.length > 100_000)) throw new BadRequestException('INVALID_BEHAVIOR_PROMPT');
    await runSerializedTransaction(this.repository.manager.connection, async (manager) => {
      const repository = manager.getRepository(SystemBehaviorSettingEntity);
      const current = await repository.findOne({ where: { behaviorKey: input.behaviorKey, projectId } });
      if (text !== undefined && resolved.agentId) {
        const agents = manager.getRepository(AgentEntity);
        const agent = await agents.findOneByOrFail({ id: resolved.agentId });
        const revision = promptRevision(agent.systemPrompt ?? '');
        if (agent.systemPrompt !== text && (!input.expectedRevision || revision !== input.expectedRevision))
          throw new ConflictException('BEHAVIOR_PROMPT_REVISION_CONFLICT');
        if (agent.systemPrompt !== text) {
          await manager.query(
            'CREATE TABLE IF NOT EXISTS behavior_prompt_history (id INTEGER PRIMARY KEY AUTOINCREMENT, projectId TEXT NOT NULL, agentId TEXT NOT NULL, previousPrompt TEXT NOT NULL, revision TEXT NOT NULL, reason TEXT, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
          );
          await manager.query('INSERT INTO behavior_prompt_history(projectId,agentId,previousPrompt,revision,reason) VALUES (?,?,?,?,?)', [
            projectId,
            agent.id,
            agent.systemPrompt,
            revision,
            input.reason ?? 'Harness editor',
          ]);
          await agents.update(agent.id, { systemPrompt: text });
        }
      }
      const prompts = { ...(current?.prompts ?? {}), ...(input.prompts ?? {}) };
      // For context-compression the agent is authoritative, so the inline prompt copy is archived
      // (never edited here). Activity messages store their prompt + modelId directly in the settings.
      if (input.behaviorKey === 'context-compression') {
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
          defaultVersion: SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey].defaultVersion,
          customized: true,
        }),
      );
    });
    return this.resolve(input.behaviorKey, projectId);
  }

  async restore(behaviorKey: SystemBehaviorKey, projectId?: string | null, expectedRevision?: string) {
    if (!projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const resolved = await this.resolve(behaviorKey, projectId);
    const prompt = behaviorKey === 'context-compression' ? migrateCompressionPrompt({}).prompt : STATUS_AGENT_PROMPT;
    return this.update({
      behaviorKey,
      projectId,
      enabled: SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey].defaultEnabled,
      prompts: { ...SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey].defaultPrompts, ...(resolved.agentId ? { prompt } : {}), mode: 'fixed' },
      expectedRevision,
    });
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

  private async ensureAgent(key: SystemBehaviorKey, projectId: string, prompts: Record<string, string>): Promise<AgentEntity> {
    const id = (prompts.__agentId ?? behaviorAgentId(projectId, key)) as AgentEntity['id'];
    const agents = this.repository.manager.getRepository(AgentEntity);
    const existing = await agents.findOneBy({ id });
    if (existing) {
      if (existing.scopeProjectId !== projectId) throw new BadRequestException('BEHAVIOR_AGENT_SCOPE_MISMATCH');
      return existing;
    }
    return runSerializedTransaction(this.repository.manager.connection, async (manager) => {
      const repository = manager.getRepository(AgentEntity);
      const concurrent = await repository.findOneBy({ id });
      if (concurrent) return concurrent;
      const created = await repository.save(
        repository.create({
          id,
          type: AgentType.SYSTEM,
          name: key === 'context-compression' ? 'Context Compression' : 'Activity Messages',
          description: `Fixed project helper agent: ${key}. Runs without tools or recursive automations.`,
          scopeType: AgentScopeType.PROJECT,
          scopeProjectId: projectId as AgentEntity['scopeProjectId'],
          systemPrompt: key === 'context-compression' ? migrateCompressionPrompt(prompts).prompt : (prompts.prompt ?? STATUS_AGENT_PROMPT),
        }),
      );
      const projects = manager.getRepository(ProjectEntity);
      const project = await projects.findOneByOrFail({ id: projectId });
      await projects.update(projectId, { linkedAgentIds: [...new Set([...(project.linkedAgentIds ?? []), created.id])] });
      return created;
    });
  }

  private systemAgencyName(key: SystemBehaviorKey): string | null {
    if (key === 'memory-extraction') return 'Memory Extraction';
    if (key === 'self-improvement') return 'Self Improvement';
    if (key === 'conversation-title') return 'Conversationtion Titles';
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
        ? 'Behavior disabled'
        : triggers.length === 0
          ? 'No configured triggers'
          : activeTriggerCount === 0
            ? 'All triggers are paused'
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
