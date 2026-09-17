import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { behaviorAgentId } from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { SystemBehaviorMigrationSeed } from '@/server/lilka/system-behaviors/outbound/seed/system-behavior-migration.seed';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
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
