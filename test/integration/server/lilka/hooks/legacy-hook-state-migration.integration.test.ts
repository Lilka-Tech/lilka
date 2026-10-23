import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { LEGACY_IMPROVEMENT_HOOK_DEFAULTS } from '@/server/lilka/hooks/domain/services/legacy-improvement-hook-defaults';
import { LILKAGENT_PROJECT_IMPROVEMENT_CONDITION } from '@/server/lilka/hooks/domain/services/lilkagent-default-hook-conditions';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT,
  LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT,
} from '@/server/shared/constants/improvement-manager.constants';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';

describe('lilkagent Hook defaults (v0)', () => {
  let db: DataSource;
  let seed: ProjectHookDefaultsService;
  const projectId = randomUUID();
  const agentId = randomUUID();

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectEntity, HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity],
    }).initialize();
    seed = new ProjectHookDefaultsService(db);
  });
  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  async function insertLilkagent() {
    await db.query(
      `CREATE TABLE IF NOT EXISTS agent_entity (id varchar PRIMARY KEY, name varchar NOT NULL, description varchar NOT NULL DEFAULT '', scopeProjectId varchar)`,
    );
    await db.query('INSERT INTO agent_entity (id, name, description, scopeProjectId) VALUES (?, ?, ?, ?)', [agentId, LILKAGENT_NAME, '', projectId]);
  }

  it('seeds agent-scoped defaults and stays idempotent', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await insertLilkagent();
    await seed.ensureForLilkagent(agentId, projectId);
    const rows = await new HookConfigurationRepository(db).listForOwner('agent', agentId);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(rows.every((row) => row.ownerType === 'agent' && row.ownerId === agentId)).toBe(true);
    expect(rows.find((row) => row.migrationSource?.kind === 'lilkagent-memory-extraction-project-v2')).toMatchObject({
      enabled: true,
      event: 'agent_message_after',
    });
    expect(rows.find((row) => row.migrationSource?.kind === 'lilkagent-memory-extraction-user-v2')).toBeTruthy();
    const countBefore = rows.length;
    await seed.ensureForLilkagent(agentId, projectId);
    expect(await new HookConfigurationRepository(db).listForOwner('agent', agentId)).toHaveLength(countBefore);
  });

  it('resolves lilkagent via ensureProjectDefaults', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await insertLilkagent();
    await seed.ensureProjectDefaults(projectId);
    expect(await new HookConfigurationRepository(db).listForOwner('agent', agentId)).not.toHaveLength(0);
  });

  it('uses the context compressor agent on compression boundaries', async () => {
    await seed.ensureForLilkagent(agentId, projectId);
    const hooks = await new HookConfigurationRepository(db).listForOwner('agent', agentId);
    for (const event of ['context_compression_before', 'context_limit_reached']) {
      const hook = hooks.find((row) => row.event === event)!;
      expect(hook.actions[0]?.config).toMatchObject({
        kind: 'agent',
        agent: { type: 'agent', id: CONTEXT_COMPRESSOR_AGENT_ID },
      });
      expect(hook.actions[0]?.config).toMatchObject({ engineSource: 'conversation' });
    }
  });
  async function installLegacyReview(kind: string) {
    await seed.ensureForLilkagent(agentId, projectId);
    const hook = (await new HookConfigurationRepository(db).listForOwner('agent', agentId)).find((row) => row.migrationSource?.kind === kind)!;
    const legacy = LEGACY_IMPROVEMENT_HOOK_DEFAULTS[kind]!;
    const action = hook.actions[0]!;
    await db.getRepository(HookDefinitionEntity).update(hook.id, { condition: legacy.condition, revision: 1 });
    await db.getRepository(HookActionEntity).update(action.id, {
      config: { ...action.config, inputTemplate: legacy.prompt } as never,
      revision: 1,
    });
    return { hook, action };
  }

  it('upgrades intact installed project and USER review hooks once without touching memory hooks', async () => {
    const repository = new HookConfigurationRepository(db);
    await seed.ensureForLilkagent(agentId, projectId);
    const before = await repository.listForOwner('agent', agentId);
    for (const kind of Object.keys(LEGACY_IMPROVEMENT_HOOK_DEFAULTS)) await installLegacyReview(kind);
    await seed.ensureForLilkagent(agentId, projectId);
    const upgraded = await repository.listForOwner('agent', agentId);
    for (const kind of Object.keys(LEGACY_IMPROVEMENT_HOOK_DEFAULTS)) {
      const hook = upgraded.find((row) => row.migrationSource?.kind === kind)!;
      expect(hook.revision).toBe(2);
      expect(hook.actions[0]!.revision).toBe(2);
      expect(hook.actions[0]!.config).toMatchObject({
        inputTemplate: kind.includes('conversation') ? LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT : LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT,
      });
      if (kind.includes('conversation')) expect(hook.condition).toEqual(LILKAGENT_PROJECT_IMPROVEMENT_CONDITION);
    }
    const memory = (rows: typeof before) => rows.filter((row) => row.migrationSource?.kind.includes('memory-extraction'));
    expect(memory(upgraded)).toEqual(memory(before));
    await seed.ensureForLilkagent(agentId, projectId);
    expect(await repository.listForOwner('agent', agentId)).toEqual(upgraded);
  });

  it('preserves disabled, customized, revised and dismissed review hooks', async () => {
    const kind = 'lilkagent-conversation-improvement-v2';
    const repository = new HookConfigurationRepository(db);
    const { hook, action } = await installLegacyReview(kind);
    const definitions = db.getRepository(HookDefinitionEntity);
    const actions = db.getRepository(HookActionEntity);
    for (const patch of [{ enabled: false }, { revision: 7 }, { condition: { op: 'always' } }]) {
      await definitions.update(hook.id, patch as never);
      const before = await repository.findDefinition(hook.id);
      await seed.ensureForLilkagent(agentId, projectId);
      expect(await repository.findDefinition(hook.id)).toEqual(before);
      await definitions.update(hook.id, { enabled: true, revision: 1, condition: LEGACY_IMPROVEMENT_HOOK_DEFAULTS[kind]!.condition });
    }
    for (const patch of [{ enabled: false }, { revision: 8 }, { config: { ...action.config, inputTemplate: 'Custom review instructions' } }]) {
      await actions.update(action.id, patch as never);
      const before = await repository.findDefinition(hook.id);
      await seed.ensureForLilkagent(agentId, projectId);
      expect(await repository.findDefinition(hook.id)).toEqual(before);
      await actions.update(action.id, {
        enabled: true,
        revision: 1,
        config: { ...action.config, inputTemplate: LEGACY_IMPROVEMENT_HOOK_DEFAULTS[kind]!.prompt } as never,
      });
    }
    await repository.deleteDefinition(hook.id, 1);
    await seed.ensureForLilkagent(agentId, projectId);
    expect((await repository.listForOwner('agent', agentId)).some((row) => row.migrationSource?.kind === kind)).toBe(false);
  });
});
