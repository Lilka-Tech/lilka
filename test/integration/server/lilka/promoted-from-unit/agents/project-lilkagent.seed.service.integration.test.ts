import { afterEach, describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { DEFAULT_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import {
  CORE_SKILL_DEFINITIONS,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  LILKA_SPECIALIST_SKILL_NAMES,
  LILKAGENT_CORE_SKILL_DEFINITIONS,
} from '@/server/lilka/skills/outbound/seed/core-skills.seed';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});

async function fixture(prompt?: string, failGrant?: string) {
  const database = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(database);
  let agent: any = prompt === undefined ? null : { id: 'agent-1', name: 'lilkagent', systemPrompt: prompt };
  const permissions = new Map<string, any>();
  const create = {
    execute: mock(async (data: any) => {
      agent = { id: 'agent-1', ...data };
      return agent;
    }),
  };
  const update = {
    execute: mock(async (_id: string, data: any) => {
      Object.assign(agent, data);
      return agent;
    }),
  };
  const query = {
    execute: mock(async (name: string, scope?: string | null) =>
      scope ? null : { id: name, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
    ),
  };
  let fail = failGrant;
  const grant = {
    execute: mock(async (data: any) => {
      if (data.skillId === fail) {
        fail = undefined;
        throw new Error('write interrupted');
      }
      if (permissions.has(data.skillId)) throw new Error('duplicate permission');
      permissions.set(data.skillId, data);
      return data;
    }),
  };
  const service = new ProjectLilkagentSeedService(
    { info() {} } as any,
    { execute: async () => (agent ? [agent] : []) } as any,
    create as any,
    update as any,
    query as any,
    grant as any,
    database,
    undefined,
    {
      findOne: async ({ where }: any) => permissions.get(where.skillId) ?? null,
      delete: async ({ skillId }: any) => {
        permissions.delete(skillId);
      },
    } as any,
  );
  return { service, database, create, update, query, grant, permissions, agent: () => agent };
}

describe('native project assistant provisioning', () => {
  it('creates the default assistant and binds the single global Lilka Harness Engineer skill without cloning', async () => {
    const f = await fixture();
    await f.service.ensureForProject('project-1');
    expect(f.create.execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'lilkagent', scopeProjectId: 'project-1', injectSkillMarkdown: true }), {
      nativeIdentityMigration: true,
    });
    expect(CORE_SKILL_DEFINITIONS).toHaveLength(9);
    expect(LILKAGENT_CORE_SKILL_DEFINITIONS).toHaveLength(1);
    expect(f.permissions.size).toBe(1);
    expect(f.permissions.has(LILKA_HARNESS_ENGINEER_SKILL_NAME)).toBe(true);
    for (const name of LILKA_SPECIALIST_SKILL_NAMES) expect(f.permissions.has(name)).toBe(false);
    expect(f.query.execute).toHaveBeenCalledWith(LILKA_HARNESS_ENGINEER_SKILL_NAME, null, true);
  });

  it('preserves edited native prompts and permissions', async () => {
    const f = await fixture(`${DEFAULT_SYSTEM_PROMPT}\nCustom restrictions`);
    await f.service.ensureForProject('project-1');
    expect(f.create.execute).not.toHaveBeenCalled();
    expect(f.update.execute).not.toHaveBeenCalled();
    expect(f.permissions.size).toBe(0);
    expect(f.grant.execute).not.toHaveBeenCalled();
  });

  it('repairs missing core skill binding even if the current prompt version was already persisted', async () => {
    const f = await fixture(DEFAULT_SYSTEM_PROMPT);
    await f.service.ensureForProject('project-1');
    expect(f.permissions.size).toBe(LILKAGENT_CORE_SKILL_DEFINITIONS.length);
    expect(f.update.execute).not.toHaveBeenCalled();
  });

  it('retries interrupted grants without duplicate inserts or marking incomplete work complete', async () => {
    const f = await fixture(DEFAULT_SYSTEM_PROMPT, LILKA_HARNESS_ENGINEER_SKILL_NAME);
    await expect(f.service.ensureForProject('project-1')).rejects.toThrow('write interrupted');
    expect(f.update.execute).not.toHaveBeenCalled();
    await f.service.ensureForProject('project-1');
    expect(f.permissions.size).toBe(LILKAGENT_CORE_SKILL_DEFINITIONS.length);
  });

  it('keeps imported project bindings instead of provisioning global-source duplicates', async () => {
    const f = await fixture(DEFAULT_SYSTEM_PROMPT);
    f.query.execute.mockImplementation(
      async (name: string, scope?: string | null) =>
        ({
          id: scope ? `imported:${name}` : name,
          name,
          installationOrigin: scope ? 'local' : 'system',
          originProjectId: scope ?? null,
          originCapabilityId: null,
        }) as any,
    );
    for (const definition of LILKAGENT_CORE_SKILL_DEFINITIONS) {
      const id = `imported:${definition.name}`;
      f.permissions.set(id, { agentId: 'agent-1', skillId: id });
    }
    await f.service.ensureForProject('project-1');
    await f.service.ensureForProject('project-1');
    expect(f.permissions.size).toBe(LILKAGENT_CORE_SKILL_DEFINITIONS.length);
    expect([...f.permissions.keys()].every((id) => id.startsWith('imported:'))).toBe(true);
    expect(f.grant.execute).not.toHaveBeenCalled();
  });

  it('does not silently succeed when a required native skill is missing', async () => {
    const f = await fixture(DEFAULT_SYSTEM_PROMPT);
    f.query.execute.mockImplementation(async () => null as any);
    await expect(f.service.ensureForProject('project-1')).rejects.toThrow('NATIVE_CORE_SKILL_UNAVAILABLE');
  });

  it('serializes concurrent provisioning and grants each native skill once', async () => {
    const f = await fixture(DEFAULT_SYSTEM_PROMPT);
    await Promise.all([f.service.ensureForProject('project-1'), f.service.ensureForProject('project-1')]);
    expect(f.permissions.size).toBe(LILKAGENT_CORE_SKILL_DEFINITIONS.length);
    expect(f.grant.execute).toHaveBeenCalledTimes(LILKAGENT_CORE_SKILL_DEFINITIONS.length);
  });
});
