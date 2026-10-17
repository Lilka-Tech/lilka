import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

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
    await db.query('INSERT INTO agent_entity (id, name, description, scopeProjectId) VALUES (?, ?, ?, ?)', [
      agentId,
      LILKAGENT_NAME,
      '',
      projectId,
    ]);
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
      expect(hook.actions[0]?.config).not.toHaveProperty('engineSource');
    }
  });
});
