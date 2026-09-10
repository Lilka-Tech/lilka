import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { behaviorAgentId, migrateCompressionPrompt } from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { SystemBehaviorMigrationSeed } from '@/server/lilka/system-behaviors/outbound/seed/system-behavior-migration.seed';

let db: DataSource;
let service: SystemBehaviorService;
let a: string;
let b: string;
let migration: SystemBehaviorMigrationSeed;
beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [resolve('src/**/*.entity.ts')], synchronize: true }).initialize();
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
  migration = new SystemBehaviorMigrationSeed(db, { warn() {} } as never);
  await migration.onModuleInit();
  service = new SystemBehaviorService(repository);
}, 30_000);
afterAll(async () => {
  await db?.destroy();
});

describe('project behavior boundaries and persistence', () => {
  it('localizes exact owned display defaults without changing custom names or prompts', async () => {
    // context-compression remains agent-backed; its agent identity/prompt localize as before.
    await service.resolve('context-compression', a);
    const agentId = behaviorAgentId(a, 'context-compression');
    await db.getRepository(AgentEntity).update(agentId as never, {
      name: 'Meu agente 🧪',
      systemPrompt: 'Meu prompt personalizado',
      description: 'Agente auxiliar fixo do projeto: context-compression. Execução sem ferramentas ou automações recursivas.',
    });
    // streaming-status is configured inline (model + prompt); its phrases live in the settings row.
    await service.resolve('streaming-status', a);
    const repo = db.getRepository(SystemBehaviorSettingEntity);
    await service.update({
      behaviorKey: 'streaming-status',
      projectId: a,
      prompts: {
        connecting: 'Preparando o contexto\nConectando ao modelo\nOrganizando a conversa',
        reasoning: 'Minha mensagem',
        prompt: 'Meu prompt',
      },
    });
    await migration.localizeOwnedDisplayDefaults();
    await migration.localizeOwnedDisplayDefaults();
    const agent = await db.getRepository(AgentEntity).findOneByOrFail({ id: agentId as never });
    expect(agent.name).toBe('Meu agente 🧪');
    expect(agent.systemPrompt).toBe('Meu prompt personalizado');
    expect(agent.description).toBe('Fixed project helper agent: context-compression. Runs without tools or recursive automations.');
    const row = await repo.findOneByOrFail({ projectId: a as never, behaviorKey: 'streaming-status' });
    expect(row.prompts.connecting).toContain('Preparing');
    expect(row.prompts.reasoning).toBe('Minha mensagem');
    expect(row.prompts.prompt).toBe('Meu prompt');
    await db.getRepository(AgentEntity).update(agentId as never, { description: 'Minha descrição' });
    await migration.localizeOwnedDisplayDefaults();
    expect((await db.getRepository(AgentEntity).findOneByOrFail({ id: agentId as never })).description).toBe('Minha descrição');
  });
  it('materializes old global values once and removes mutable globals', async () => {
    expect((await service.resolve('context-compression', a)).enabled).toBe(false);
    expect((await service.resolve('context-compression', b)).prompts.prompt).toBe('custom summary');
    await migration.onModuleInit();
    expect((await db.query('SELECT * FROM system_behavior_setting_entity WHERE projectId IS NULL')).length).toBe(0);
    expect((await db.query('SELECT * FROM behavior_legacy_backup')).length).toBe(1);
  });
  it('rejects global writes and resolves missing read scope to real home', async () => {
    await expect(service.update({ behaviorKey: 'context-compression', enabled: true })).rejects.toThrow('BEHAVIOR_PROJECT_REQUIRED');
    expect((await service.resolve('context-compression')).projectId).toBe(a);
    await expect(service.resolve('context-compression', 'missing')).rejects.toThrow('BEHAVIOR_PROJECT_NOT_FOUND');
  });
  it('updates one prompt, preserves stable agent identity and detects concurrent edits', async () => {
    const original = await service.resolve('context-compression', a);
    const outcomes = await Promise.allSettled(
      ['first', 'second'].map((prompt) =>
        service.update({ behaviorKey: 'context-compression', projectId: a, prompts: { prompt }, expectedRevision: original.promptRevision! }),
      ),
    );
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    const current = await service.resolve('context-compression', a);
    expect(current.prompts.conversation).toBe(current.prompts.preflight);
    expect(current.prompts.preflight).toBe(current.prompts.toolCalls);
    expect((await service.resolve('context-compression', b)).prompts.prompt).toBe('custom summary');
    await service.update({
      behaviorKey: 'context-compression',
      projectId: a,
      prompts: { prompt: current.prompts.prompt },
      expectedRevision: original.promptRevision!,
    });
    expect((await db.query('SELECT * FROM behavior_prompt_history')).length).toBe(1);
    expect(current.agentId).toBe(behaviorAgentId(a, 'context-compression'));
    expect((await db.getRepository(ProjectEntity).findOneByOrFail({ id: a })).linkedAgentIds).toContain(current.agentId!);
  });
  it('creates title agency in the same boot after the canonical agent and preserves renamed identity', async () => {
    await migration.ensureTitleAgencies();
    expect(await db.getRepository(AgencyEntity).count()).toBe(0);
    const agents = db.getRepository(AgentEntity);
    await agents.save(agents.create({ name: 'Conversation Titler', description: 'title', systemPrompt: 'custom title' }));
    await migration.ensureTitleAgencies();
    const agency = await db.getRepository(AgencyEntity).findOneByOrFail({ projectId: a as never });
    await db.getRepository(AgencyEntity).update(agency.id, { name: 'Renamed title agency' });
    await migration.ensureTitleAgencies();
    expect(await db.getRepository(AgencyEntity).count()).toBe(1);
    expect(agency.entryStepId).toBeTruthy();
  });
  it('recovers only this project effective migrated variants through the normal revision-checked editor', async () => {
    const backup = (await db.query('SELECT data FROM behavior_legacy_backup'))[0];
    const rows = JSON.parse(backup.data);
    rows.push({ projectId: a, behaviorKey: 'context-compression', prompts: JSON.stringify({ preflight: 'private A preparation' }) });
    await db.query('UPDATE behavior_legacy_backup SET data = ?', [JSON.stringify(rows)]);
    const own = await service.compressionPromptAlternatives(a);
    expect(own.selectedVariant).toBe('Conversation');
    expect(own.alternatives.find((value) => value.key === 'preflight')?.prompt).toBe('private A preparation');
    const other = await service.compressionPromptAlternatives(b);
    expect(other.alternatives.some((value) => value.prompt === 'private A preparation')).toBe(false);
    await expect(service.compressionPromptAlternatives('missing')).rejects.toThrow('BEHAVIOR_PROJECT_NOT_FOUND');
    const current = await service.resolve('context-compression', a);
    await service.update({
      behaviorKey: 'context-compression',
      projectId: a,
      prompts: { prompt: own.alternatives.find((value) => value.key === 'preflight')!.prompt },
      expectedRevision: current.promptRevision!,
    });
    expect((await service.resolve('context-compression', a)).prompts.prompt).toBe('private A preparation');
  });
  it('selects divergent legacy customization deterministically without concatenation', () => {
    const result = migrateCompressionPrompt({ conversation: 'one', preflight: 'two', toolCalls: 'three' });
    expect(result.prompt).toBe('one');
    expect(result.alternatives).toEqual({ conversation: 'one', preflight: 'two', toolCalls: 'three' });
  });
});
