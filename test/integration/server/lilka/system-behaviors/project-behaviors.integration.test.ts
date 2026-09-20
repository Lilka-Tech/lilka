import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { SystemAgenciesSeed } from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { behaviorAgentId } from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { SystemBehaviorMigrationSeed } from '@/server/lilka/system-behaviors/outbound/seed/system-behavior-migration.seed';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { TriggerScopePolicyService } from '@/server/lilka/triggers/domain/services/trigger-scope-policy.service';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

let db: DataSource;
let service: SystemBehaviorService;
let a: string;
let b: string;
let migration: SystemBehaviorMigrationSeed;
beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
  const projects = db.getRepository(ProjectEntity);
  a = (await projects.save(projects.create({ name: 'A', localFolderPath: homedir() }))).id;
  b = (await projects.save(projects.create({ name: 'B' }))).id;
  const repository = db.getRepository(SystemBehaviorSettingEntity);
  await repository.save(
    repository.create({
      behaviorKey: 'context-compression',
      enabled: false,
      prompts: { conversation: 'custom summary' },
      defaultVersion: 'old',
      customized: true,
    }),
  );
  // Simulate a legacy install where compression was backed by a conversable agent linked to project A.
  const agents = db.getRepository(AgentEntity);
  const legacyAgentId = behaviorAgentId(a, 'context-compression');
  await agents.save(agents.create({ id: legacyAgentId as never, name: 'Context Compression', description: 'legacy', systemPrompt: 'legacy prompt A' }));
  await projects.update(a, { linkedAgentIds: [legacyAgentId] });

  migration = new SystemBehaviorMigrationSeed(db, { warn() {}, info() {} } as never);
  await migration.onModuleInit();
  service = new SystemBehaviorService(repository);
}, 30_000);
afterAll(async () => {
  await db?.destroy();
});

describe('agent-less project behaviors and persistence', () => {
  it('recovers a behavior trigger orphaned by a legacy snapshot and never clears it on reimport', async () => {
    const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
    const projects = db.getRepository(ProjectEntity),
      agencies = db.getRepository(AgencyEntity),
      agents = db.getRepository(AgentEntity);
    const triggers = db.getRepository(TriggerEntity),
      steps = db.getRepository(StepEntity);
    const project = await projects.save({ name: 'Restart recovery' });
    const agency = await agencies.save({ name: 'Self Improvement', description: 'owned', projectId: project.id, behaviorKey: 'self-improvement' });
    const agent = await agents.save({ name: 'Improvement Manager', description: 'owned', type: AgentType.SYSTEM });
    await projects.update(project.id, { linkedAgencyIds: [agency.id] });
    const orphan = await triggers.save({
      projectId: project.id,
      name: 'Self Improvement (daily)',
      type: TriggerType.CRON,
      behaviorKey: 'self-improvement',
      agencyId: null,
      isActive: true,
      cronExpression: '0 9 * * *',
    });
    const foreign = await triggers.save({
      projectId: a,
      name: 'Foreign behavior',
      type: TriggerType.CRON,
      behaviorKey: 'self-improvement',
      agencyId: null,
      isActive: true,
    });
    const userOwned = await triggers.save({ projectId: project.id, name: 'Personal schedule', type: TriggerType.CRON, agencyId: null, isActive: true });
    const triggerRepository = new TriggerRepository(logger, triggers);
    const seed = new SystemAgenciesSeed(
      logger,
      { execute: () => agencies.find() } as never,
      {
        execute: () => {
          throw new Error('Recovery must not duplicate the agency');
        },
      } as never,
      {
        findSequenceByAgency: (agencyId: string) => steps.find({ where: { agencyId } }),
        create: (data: object) => steps.save(data),
        update: (data: object) => steps.save(data),
      } as never,
      { update: (id: string, data: object) => agencies.update(id, data) } as never,
      { execute: async () => [agent] } as never,
      new CreateTriggerUseCase(
        logger,
        triggerRepository,
        { notifyCreated() {} } as never,
        new TriggerScopePolicyService(projects, agencies, agents, db.getRepository(ConversationEntity)),
      ),
      new QueryTriggersUseCase(logger, triggerRepository),
      {
        execute: () => {
          throw new Error('Unexpected legacy trigger');
        },
      } as never,
      {
        execute: () => {
          throw new Error('Unexpected trigger deletion');
        },
      } as never,
      { execute: async () => ({ id: a }) } as never,
      db,
    );
    await seed.seedForProject(project.id, false);
    await seed.seedForProject(project.id, false);
    expect(await triggers.findOneByOrFail({ id: orphan.id })).toMatchObject({ agencyId: agency.id, isActive: false, cronExpression: '0 9 * * *' });
    expect(await triggers.count({ where: { projectId: project.id, name: 'Self Improvement (daily)' } })).toBe(1);
    expect(await triggers.findOneByOrFail({ id: foreign.id })).toMatchObject({ agencyId: null, isActive: true });
    expect(await triggers.findOneByOrFail({ id: userOwned.id })).toMatchObject({ agencyId: null, isActive: true });

    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.name = project.name;
    snapshot.triggers.push({ ref: `trigger:${orphan.id}`, type: 'cron', name: orphan.name, isActive: false, agencyRef: null });
    const apply = Object.assign(Object.create(ApplyProjectSnapshotUseCase.prototype), {
      _logger: logger,
      triggers,
      skills: db.getRepository(SkillEntity),
      projects: {
        findById: (id: string) => projects.findOneBy({ id }),
        findAll: () => projects.find(),
        update: (id: string, data: object) => projects.update(id, data),
      },
      refs: { resolveMappedLocalId: async () => orphan.id, registerMapping: async () => {} },
    }) as ApplyProjectSnapshotUseCase;
    await apply.execute(project.id, snapshot);
    expect((await triggers.findOneByOrFail({ id: orphan.id })).agencyId).toBe(agency.id);

    // A marker may be absent in old installs. The actual target still proves
    // ownership, even when a user has renamed the schedule.
    Object.assign(apply, {
      agencies: { findAgenciesByIds: async () => [agency] },
      agents: { findAgentsByIds: async () => [{ ...agent, behaviorKey: 'self-improvement' }] },
    });
    for (const target of [
      { agencyId: agency.id, agentId: null },
      { agencyId: null, agentId: agent.id },
    ]) {
      await triggers.update(orphan.id, { behaviorKey: null, ...target });
      await apply.execute(project.id, snapshot);
      expect(await triggers.findOneByOrFail({ id: orphan.id })).toMatchObject(target);
    }
  });

  it('keeps all seeded behavior schedules idempotent across two restarts and preserves homonymous user triggers', async () => {
    const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
    const projects = db.getRepository(ProjectEntity),
      agencies = db.getRepository(AgencyEntity),
      agents = db.getRepository(AgentEntity),
      triggers = db.getRepository(TriggerEntity),
      steps = db.getRepository(StepEntity);
    const project = await projects.save({ name: 'Two restarts' });
    const systemAgents = await agents.save(
      ['Conversation Titler', 'Chronicle Curator', 'Operational Memory Curator', 'Improvement Manager'].map((name) => ({ name, type: AgentType.SYSTEM })),
    );
    // Ambiguous legacy rows have no surviving proof of ownership. Never adopt
    // them by name, and never let their names make application startup fail.
    const userSchedules = await triggers.save(
      ['Self Improvement (daily)', 'Conversation Titles (daily)', 'Chronicle Curation (daily)'].map((name) => ({
        projectId: project.id,
        name,
        type: TriggerType.CRON,
        isActive: false,
        cronExpression: '0 9 * * *',
      })),
    );
    const triggerRepository = new TriggerRepository(logger, triggers);
    const seed = new SystemAgenciesSeed(
      logger,
      { execute: () => agencies.find() } as never,
      {
        execute: async (data: object) => {
          const agency = await agencies.save(data);
          const current = await projects.findOneByOrFail({ id: project.id });
          await projects.update(project.id, { linkedAgencyIds: [...(current.linkedAgencyIds ?? []), agency.id] });
          return agency;
        },
      } as never,
      {
        findSequenceByAgency: (agencyId: string) => steps.find({ where: { agencyId } }),
        create: (data: object) => steps.save(data),
        update: (data: object) => steps.save(data),
        delete: (id: string) => steps.delete(id),
      } as never,
      { update: (id: string, data: object) => agencies.update(id, data) } as never,
      { execute: async () => systemAgents } as never,
      new CreateTriggerUseCase(
        logger,
        triggerRepository,
        { notifyCreated() {} } as never,
        new TriggerScopePolicyService(projects, agencies, agents, db.getRepository(ConversationEntity)),
      ),
      new QueryTriggersUseCase(logger, triggerRepository),
      { execute: (projectId: string, id: string, isActive: boolean) => triggers.update({ id, projectId }, { isActive }) } as never,
      { execute: (projectId: string, id: string) => triggers.delete({ id, projectId }) } as never,
      { execute: async () => ({ id: a }) } as never,
      db,
    );
    let ownedTriggerId: string | undefined;
    for (let boot = 0; boot < 3; boot++) {
      await seed.seedForProject(project.id, false);
      const ownedAgencies = await agencies.find({ where: { projectId: project.id } });
      expect(ownedAgencies).toHaveLength(4);
      const schedules = await triggers.find({ where: { projectId: project.id } });
      expect(schedules).toHaveLength(4);
      const owned = schedules.filter((trigger) => trigger.behaviorKey);
      expect(owned).toHaveLength(1);
      expect(owned[0]).toMatchObject({
        name: 'Self Improvement (daily) (2)',
        behaviorKey: 'self-improvement',
        agencyId: ownedAgencies.find((agency) => agency.behaviorKey === 'self-improvement')!.id,
        isActive: false,
      });
      ownedTriggerId ??= owned[0].id;
      expect(owned[0].id).toBe(ownedTriggerId);
      for (const user of userSchedules)
        expect(schedules.find((trigger) => trigger.id === user.id)).toMatchObject({
          name: user.name,
          behaviorKey: null,
          agencyId: null,
          agentId: null,
          cronExpression: '0 9 * * *',
        });
      await projects.update(project.id, { linkedAgencyIds: ownedAgencies.map((agency) => agency.id) });
    }
    // A missing default schedule is restored and marked immediately, while
    // non-cron behaviors retain their absence of any seeded schedule.
    await triggers.delete(ownedTriggerId!);
    await seed.seedForProject(project.id, false);
    expect(await triggers.findOneByOrFail({ projectId: project.id, behaviorKey: 'self-improvement' })).toMatchObject({ isActive: false });
    expect(await triggers.count({ where: { projectId: project.id } })).toBe(4);
  });

  it('migrates the backing compression agent into the settings row and deletes it', async () => {
    const legacyAgentId = behaviorAgentId(a, 'context-compression');
    // The migration deleted the backing agent and unlinked it from the project.
    expect(await db.getRepository(AgentEntity).findOneBy({ id: legacyAgentId as never })).toBeNull();
    const project = await db.getRepository(ProjectEntity).findOneByOrFail({ id: a });
    expect(project.linkedAgentIds ?? []).not.toContain(legacyAgentId);
    // The prompt was preserved on the settings row as systemPrompt.
    const resolved = await service.resolve('context-compression', a);
    expect(resolved.agentId).toBeNull();
    expect(resolved.prompts.systemPrompt).toBe('legacy prompt A');
  });

  it('materializes old global values once and removes mutable globals', async () => {
    // Project B had no local override; it inherits the migrated global prompt.
    expect((await service.resolve('context-compression', b)).prompts.systemPrompt).toBe('custom summary');
    await migration.onModuleInit();
    expect((await db.query('SELECT * FROM system_behavior_setting_entity WHERE projectId IS NULL')).length).toBe(0);
    expect((await db.query('SELECT * FROM behavior_legacy_backup')).length).toBe(1);
  });

  it('rejects global writes and resolves missing read scope to real home', async () => {
    await expect(service.update({ behaviorKey: 'context-compression', enabled: true })).rejects.toThrow('BEHAVIOR_PROJECT_REQUIRED');
    expect((await service.resolve('context-compression')).projectId).toBe(a);
    await expect(service.resolve('context-compression', 'missing')).rejects.toThrow('BEHAVIOR_PROJECT_NOT_FOUND');
  });

  it('updates the system prompt with settings-row revision concurrency and never creates an agent', async () => {
    const original = await service.resolve('context-compression', a);
    const outcomes = await Promise.allSettled(
      ['first', 'second'].map((systemPrompt) =>
        service.update({ behaviorKey: 'context-compression', projectId: a, prompts: { systemPrompt }, expectedRevision: original.promptRevision! }),
      ),
    );
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    const current = await service.resolve('context-compression', a);
    // The legacy mirror keys still reflect the system prompt for backward-compatible consumers.
    expect(current.prompts.conversation).toBe(current.prompts.systemPrompt);
    expect(current.prompts.preflight).toBe(current.prompts.toolCalls);
    // No agent row exists and no history table is written.
    expect(current.agentId).toBeNull();
    expect(await db.getRepository(AgentEntity).findOneBy({ id: behaviorAgentId(a, 'context-compression') as never })).toBeNull();
  });

  it('restores compression defaults', async () => {
    await service.update({ behaviorKey: 'context-compression', projectId: a, prompts: { systemPrompt: 'temporary' } });
    const restored = await service.restore('context-compression', a);
    expect(restored.prompts.systemPrompt).toBe(CODEX_COMPACTION_PROMPT);
  });

  it('recovers legacy compression variants through the revision-checked editor', async () => {
    const backup = (await db.query('SELECT data FROM behavior_legacy_backup'))[0];
    const rows = JSON.parse(backup.data);
    rows.push({ projectId: a, behaviorKey: 'context-compression', prompts: JSON.stringify({ preflight: 'private A preparation' }) });
    await db.query('UPDATE behavior_legacy_backup SET data = ?', [JSON.stringify(rows)]);
    const own = await service.compressionPromptAlternatives(a);
    expect(own.alternatives.find((value) => value.key === 'preflight')?.prompt).toBe('private A preparation');
    const other = await service.compressionPromptAlternatives(b);
    expect(other.alternatives.some((value) => value.prompt === 'private A preparation')).toBe(false);
    await expect(service.compressionPromptAlternatives('missing')).rejects.toThrow('BEHAVIOR_PROJECT_NOT_FOUND');
  });

  it('never reports an enabled agent-less behavior as blocked for missing triggers', async () => {
    await service.update({ behaviorKey: 'context-compression', projectId: a, enabled: true });
    const enabled = await service.resolve('context-compression', a);
    expect(enabled.configuredTriggerCount).toBe(0);
    expect(enabled.triggerActive).toBe(true);
    expect(enabled.blockedReason).toBeNull();
    await service.update({ behaviorKey: 'context-compression', projectId: a, enabled: false });
    const disabled = await service.resolve('context-compression', a);
    expect(disabled.triggerActive).toBe(false);
    expect(disabled.blockedReason).toBe('Behavior disabled');
  });

  it('enforces revision concurrency on restore of streaming-status phrase fields', async () => {
    await service.update({ behaviorKey: 'streaming-status', projectId: a, prompts: { connecting: 'A', reasoning: 'B' } });
    const stale = (await service.resolve('streaming-status', a)).promptRevision!;
    // A concurrent edit advances the revision.
    await service.update({ behaviorKey: 'streaming-status', projectId: a, prompts: { connecting: 'C' } });
    await expect(service.restore('streaming-status', a, stale)).rejects.toThrow('BEHAVIOR_PROMPT_REVISION_CONFLICT');
  });
});
