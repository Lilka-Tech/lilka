import { homedir } from 'node:os';
import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { isRuntimeContextBehaviorKey } from '@/server/shared/types/runtime-context-behavior';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { BehaviorBindingService } from './behavior-binding.service';
import { behaviorSettingsRevision, migrateCompressionPrompt, pickExecutorPromptFields, promptRevision, resolveAgentlessConfig } from './behavior-prompt';

export type BehaviorStepInput = { id?: string; name: string; description: string; maxRetries?: number };

@Injectable()
export class SystemBehaviorService {
  constructor(
    @InjectRepository(SystemBehaviorSettingEntity) private readonly repository: Repository<SystemBehaviorSettingEntity>,
    @Optional() @InjectRepository(TriggerEntity) private readonly triggers?: Repository<TriggerEntity>,
    @Optional() @InjectRepository(AgencyEntity) private readonly agencies?: Repository<AgencyEntity>,
    @Optional() @InjectRepository(AgentEntity) private readonly agents?: Repository<AgentEntity>,
    @Optional() private readonly steps?: StepRepository,
    @Optional() private readonly binding?: BehaviorBindingService,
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
      Object.assign(
        prompts,
        pickExecutorPromptFields({
          executorKind: config.executorKind,
          ...(config.executorKind === 'acp'
            ? { agentId: config.agentId ?? '' }
            : config.executorKind === 'decision'
              ? { decisionModelId: config.decisionModelId ?? '' }
              : { modelId: config.modelId ?? '' }),
        }),
      );
      // Backwards-compatible mirror for the legacy `prompt` field and the compression variant keys.
      prompts.prompt = config.systemPrompt;
      if (behaviorKey === 'context-compression') {
        prompts.conversation = prompts.preflight = prompts.toolCalls = config.systemPrompt;
      }
    } else {
      Object.assign(prompts, pickExecutorPromptFields(await this.resolveAgencyExecutor(behaviorKey, projectId)));
    }

    const operational = await this.operationalState(behaviorKey, projectId, enabled);
    const structure = await this.resolveAgencyStructure(behaviorKey, projectId);
    return {
      ...definition,
      projectId: projectId ?? null,
      enabled,
      globalEnabled: true,
      hasOverride: Boolean(project),
      prompts,
      agentId: structure.agentId,
      ownedAgencyId: structure.agencyId,
      sharedPrompt: structure.sharedPrompt,
      steps: structure.steps,
      promptRevision:
        definition.kind === 'agent-less'
          ? behaviorSettingsRevision(project?.prompts ?? {})
          : structure.sharedPrompt
            ? promptRevision(structure.sharedPrompt)
            : null,
      mode: prompts.mode === 'fixed' ? ('fixed' as const) : ('agent' as const),
      customized: project?.customized ?? false,
      ...operational,
    };
  }

  /**
   * For agency-backed behaviors, read the owned agency's ordered executable steps and the shared
   * system prompt (the single behavior-owned agent's systemPrompt, applied to every step). Returns
   * empty structure for agent-less behaviors (compression, streaming), which have no agency.
   */
  private async resolveAgencyStructure(
    behaviorKey: SystemBehaviorKey,
    projectId: string,
  ): Promise<{
    agencyId: string | null;
    agentId: string | null;
    sharedPrompt: string | null;
    steps: Array<{ id: string; name: string; description: string; maxRetries: number; curationStage: string | null }>;
  }> {
    if (SYSTEM_BEHAVIOR_DEFINITIONS[behaviorKey].kind !== 'agency-backed' || !this.binding || !this.steps) {
      return { agencyId: null, agentId: null, sharedPrompt: null, steps: [] };
    }
    const bound = await this.binding.resolve(behaviorKey, projectId);
    if (!bound.agencyId) return { agencyId: null, agentId: null, sharedPrompt: null, steps: [] };
    const ordered = (await this.steps.findSequenceByAgency(bound.agencyId)).filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind));
    const stepAgentId = ordered.find((step) => step.agentId)?.agentId ?? null;
    const sharedPrompt = stepAgentId && this.agents ? ((await this.agents.findOneBy({ id: stepAgentId as never }))?.systemPrompt ?? null) : null;
    return {
      agencyId: bound.agencyId,
      agentId: stepAgentId,
      sharedPrompt,
      steps: ordered.map((step) => ({
        id: step.id,
        name: step.name,
        description: step.description ?? '',
        maxRetries: step.maxRetries ?? 0,
        curationStage: step.curationStage ?? null,
      })),
    };
  }

  async update(input: {
    behaviorKey: SystemBehaviorKey;
    projectId?: string | null;
    enabled?: boolean;
    prompts?: Record<string, string>;
    /** When true, incoming prompts replace the stored row instead of merging (runtime policy projection). */
    replacePrompts?: boolean;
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
    const emptyAllowed = input.behaviorKey === 'streaming-status' || (definition.kind === 'agent-less' && isRuntimeContextBehaviorKey(input.behaviorKey));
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

      const prompts = input.replacePrompts ? { ...incoming } : { ...(current?.prompts ?? {}), ...incoming };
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
      if (definition.kind === 'agency-backed' && ['executorKind', 'modelId', 'agentId', 'decisionModelId'].some((key) => incoming[key] !== undefined)) {
        await this.applyAgencyExecutor(input.behaviorKey, projectId, pickExecutorPromptFields({ ...prompts, ...incoming }));
      }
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
      prompts: { ...definition.defaultPrompts },
      expectedRevision,
    });
  }

  /**
   * Enable/disable and optionally reschedule the seeded trigger backing an agency behavior
   * (conversation-title, memory-extraction, self-improvement, chronicle). Structural edits to
   * the agency itself happen in the Workshop; the Behaviors hub only touches the trigger.
   */
  async updateTrigger(input: {
    behaviorKey: SystemBehaviorKey;
    projectId: string;
    isActive?: boolean;
    cronExpression?: string | null;
    timezone?: string | null;
  }) {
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
      if (input.timezone !== undefined && trigger.type === TriggerType.CRON) trigger.timezone = input.timezone ?? null;
      await this.triggers.save(trigger);
      this.runtime?.notifyUpdated(trigger);
    }
    return this.resolve(input.behaviorKey, projectId);
  }

  /**
   * Write the shared system prompt for an agency-backed behavior. The prompt lives on the single
   * behavior-owned agent used by every step of the owned agency. Optimistic concurrency uses the
   * agent prompt revision.
   */
  async updateSharedPrompt(input: { behaviorKey: SystemBehaviorKey; projectId: string; prompt: string; expectedRevision?: string }) {
    if (!input.projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey];
    if (definition.kind !== 'agency-backed') throw new BadRequestException('BEHAVIOR_NOT_AGENCY_BACKED');
    if (!input.prompt.trim() || input.prompt.length > 100_000) throw new BadRequestException('INVALID_BEHAVIOR_PROMPT');
    const projectId = await this.projectScope(input.projectId);
    const structure = await this.resolveAgencyStructure(input.behaviorKey, projectId);
    if (!structure.agentId || !this.agents) throw new BadRequestException('BEHAVIOR_AGENT_NOT_FOUND');
    const agent = await this.agents.findOneByOrFail({ id: structure.agentId as never });
    const revision = promptRevision(agent.systemPrompt ?? '');
    if (agent.systemPrompt !== input.prompt && input.expectedRevision && revision !== input.expectedRevision)
      throw new ConflictException('BEHAVIOR_PROMPT_REVISION_CONFLICT');
    if (agent.systemPrompt !== input.prompt) await this.agents.update(agent.id, { systemPrompt: input.prompt } as never);
    return this.resolve(input.behaviorKey, projectId);
  }

  /**
   * Replace the ordered executable steps of an agency-backed behavior's owned agency. Steps are
   * matched by id when provided (update) and created otherwise; missing ids are deleted. All steps
   * share the single behavior-owned agent. curationStage assignments are preserved by position for
   * curation behaviors and never accepted from the client. Terminal steps are untouched.
   */
  async updateSteps(input: { behaviorKey: SystemBehaviorKey; projectId: string; steps: BehaviorStepInput[] }) {
    if (!input.projectId) throw new BadRequestException('BEHAVIOR_PROJECT_REQUIRED');
    const definition = SYSTEM_BEHAVIOR_DEFINITIONS[input.behaviorKey];
    if (definition.kind !== 'agency-backed') throw new BadRequestException('BEHAVIOR_NOT_AGENCY_BACKED');
    if (!this.binding || !this.steps || !this.agencies) throw new BadRequestException('BEHAVIOR_STEPS_UNAVAILABLE');
    if (!input.steps.length) throw new BadRequestException('BEHAVIOR_REQUIRES_AT_LEAST_ONE_STEP');
    for (const step of input.steps) {
      if (!step.name.trim()) throw new BadRequestException('BEHAVIOR_STEP_NAME_REQUIRED');
      if (!step.description.trim()) throw new BadRequestException('BEHAVIOR_STEP_DESCRIPTION_REQUIRED');
    }
    const projectId = await this.projectScope(input.projectId);
    const bound = await this.binding.resolve(input.behaviorKey, projectId);
    if (!bound.agencyId) throw new BadRequestException('BEHAVIOR_AGENCY_NOT_FOUND');
    const existing = (await this.steps.findSequenceByAgency(bound.agencyId)).filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind));
    const finalStep = (await this.steps.findByAgency(bound.agencyId)).find((step) => step.stepKind === 'final');
    const sharedAgentId = existing.find((step) => step.agentId)?.agentId ?? bound.agentId ?? undefined;
    // Preserve curationStage by ordinal position (curation pipelines are position-defined).
    const priorStages = existing.map((step) => step.curationStage ?? null);

    const keptIds = new Set<string>();
    const orderedIds: string[] = [];
    for (const [index, step] of input.steps.entries()) {
      const match = step.id ? existing.find((candidate) => candidate.id === step.id) : undefined;
      const curationStage = priorStages[index] ?? null;
      if (match) {
        await this.steps.update({ id: match.id, name: step.name, description: step.description, maxRetries: step.maxRetries ?? 1, agentId: sharedAgentId });
        keptIds.add(match.id);
        orderedIds.push(match.id);
      } else {
        const created = await this.steps.create({
          agencyId: bound.agencyId,
          agentId: sharedAgentId,
          name: step.name,
          description: step.description,
          maxRetries: step.maxRetries ?? 1,
          curationStage,
        });
        keptIds.add(created.id);
        orderedIds.push(created.id);
      }
    }
    for (const step of existing) if (!keptIds.has(step.id)) await this.steps.delete(step.id);
    // Rewire linear routes: each step points to the next, last points to the final step.
    for (const [index, id] of orderedIds.entries()) {
      const next = orderedIds[index + 1] ?? finalStep?.id;
      await this.steps.update({ id, allowedNextStepIds: next ? [next] : [] });
    }
    if (orderedIds[0]) await this.agencies.update(bound.agencyId as never, { entryStepId: orderedIds[0] } as never);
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

  private async resolveAgencyExecutor(
    behaviorKey: SystemBehaviorKey,
    projectId: string,
  ): Promise<{ executorKind: 'model' | 'acp'; modelId?: string; agentId?: string }> {
    if (!this.binding || !this.agents) return { executorKind: 'model' };
    const bound = await this.binding.resolve(behaviorKey, projectId);
    if (!bound.agentId) return { executorKind: 'model' };
    const ownedAgent = await this.agents.findOne({ where: { id: bound.agentId as never }, relations: { model: true } });
    if (!ownedAgent) return { executorKind: 'model' };
    const structure = await this.resolveAgencyStructure(behaviorKey, projectId);
    const stepAgentId = structure.agentId;
    if (stepAgentId && stepAgentId !== bound.agentId) {
      return { executorKind: 'acp', agentId: stepAgentId };
    }
    const modelId = ownedAgent.model?.id ?? null;
    return modelId ? { executorKind: 'model', modelId } : { executorKind: 'model' };
  }

  private async applyAgencyExecutor(behaviorKey: SystemBehaviorKey, projectId: string, input: Record<string, string>): Promise<void> {
    if (!this.binding || !this.agents || !this.steps) throw new BadRequestException('BEHAVIOR_EXECUTOR_UNAVAILABLE');
    const bound = await this.binding.resolve(behaviorKey, projectId);
    if (!bound.agentId || !bound.agencyId) throw new BadRequestException('BEHAVIOR_AGENT_NOT_FOUND');
    const executorKind = input.executorKind === 'acp' ? 'acp' : 'model';
    const executableSteps = (await this.steps.findSequenceByAgency(bound.agencyId)).filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind));
    if (executorKind === 'acp') {
      const agentId = input.agentId?.trim();
      if (!agentId) throw new BadRequestException('BEHAVIOR_ACP_AGENT_REQUIRED');
      const agent = await this.agents.findOneBy({ id: agentId as never });
      if (!agent) throw new BadRequestException('BEHAVIOR_AGENT_NOT_FOUND');
      for (const step of executableSteps) {
        await this.steps.update({ id: step.id, agentId });
      }
      return;
    }
    const modelId = input.modelId?.trim() || null;
    await this.agents.update(bound.agentId, { model: modelId ? { id: modelId } : null } as never);
    for (const step of executableSteps) {
      await this.steps.update({ id: step.id, agentId: bound.agentId });
    }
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
    if (!this.triggers) return [];
    // Rename-proof: resolve by the behaviorKey marker first.
    const marked = await this.triggers.find({ where: { behaviorKey: key, ...(projectId ? { projectId } : {}) } as never });
    if (marked.length) return marked;
    // Fallback for installs that have not been re-seeded yet: match by the seeded agency name.
    const agencyName = this.systemAgencyName(key);
    if (!agencyName || !this.agencies) return [];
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
        triggerTimezone: null as string | null,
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
      triggerTimezone: cronTrigger?.timezone ?? null,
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
