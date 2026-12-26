import { afterEach, describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { DEFAULT_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import type { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/system/general/web-research.constants';
import { WORK_BROWSER_ALL_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';

describe('1.9 — ProjectLilkagentSeedService headless & Work Browser availability gating', () => {
  const databases: DataSource[] = [];
  const originalHeadless = process.env.LILKA_HEADLESS;

  afterEach(async () => {
    if (originalHeadless === undefined) delete process.env.LILKA_HEADLESS;
    else process.env.LILKA_HEADLESS = originalHeadless;
    for (const db of databases.splice(0)) {
      if (db.isInitialized) await db.destroy();
    }
  });

  async function createFixture(workBrowserAvailable?: boolean, initialAgent?: Record<string, unknown> | null) {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    databases.push(db);
    let agent: Record<string, unknown> | null = initialAgent ?? null;
    const grantedToolIds = new Set<string>();
    const grantedSkillIds = new Set<string>();
    const createExecute = mock(async (data: Record<string, unknown>) => {
      agent = { id: 'agent-1', ...data };
      return agent;
    });
    const updateExecute = mock(async (_id: string, patch: Record<string, unknown>) => {
      agent = { ...(agent ?? {}), ...patch };
      return agent;
    });

    const service = new ProjectLilkagentSeedService(
      { info() {} } as never,
      { execute: async () => (agent ? [agent] : []) } as never,
      { execute: createExecute } as never,
      { execute: updateExecute } as never,
      {
        execute: mock(async (name: string, scope?: string | null) =>
          scope ? null : { id: `skill:${name}`, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
        ),
      } as never,
      {
        execute: mock(async (data: { toolId?: string; skillId?: string }) => {
          if (data.toolId) grantedToolIds.add(data.toolId);
          if (data.skillId) grantedSkillIds.add(data.skillId);
          return data;
        }),
      } as never,
      db,
      {
        execute: mock(async ({ name }: { name?: string }) => (name ? [{ id: `tool:${name}`, name }] : [])),
      } as never,
      {
        findOne: async ({ where }: { where: { toolId?: string; skillId?: string } }) => {
          if (where.toolId && grantedToolIds.has(where.toolId)) return { toolId: where.toolId };
          if (where.skillId && grantedSkillIds.has(where.skillId)) return { skillId: where.skillId };
          return null;
        },
        delete: async () => undefined,
      } as never,
      undefined,
      workBrowserAvailable === undefined ? undefined : ({ isAvailable: () => workBrowserAvailable } as unknown as WorkBrowserPort),
    );

    return { service, grantedToolIds, grantedSkillIds, createExecute, updateExecute };
  }

  it('creates project lilkagent with temperature unset instead of forcing 0.7', async () => {
    process.env.LILKA_HEADLESS = 'true';
    const { service, createExecute } = await createFixture(false);

    await service.ensureForProject('project-1');

    expect(createExecute).toHaveBeenCalledTimes(1);
    const createdPayload = createExecute.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(createdPayload.temperature).toBeUndefined();
    expect(createdPayload.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
  });

  it('clears legacy temperature 0.7 during managed prompt migration while preserving explicit custom temperatures', async () => {
    process.env.LILKA_HEADLESS = 'true';
    const legacyFixture = await createFixture(false, {
      id: 'agent-legacy',
      name: 'lilkagent',
      temperature: 0.7,
      systemPrompt: 'You are lilkagent.\n\n2026-12-23.project-assistant.v9',
    });

    await legacyFixture.service.ensureForProject('project-1');

    expect(legacyFixture.updateExecute).toHaveBeenCalledWith(
      'agent-legacy',
      expect.objectContaining({
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        injectSkillMarkdown: true,
        temperature: null,
      }),
      { nativeIdentityMigration: true },
    );

    const customTempFixture = await createFixture(false, {
      id: 'agent-custom-temp',
      name: 'lilkagent',
      temperature: 0.2,
      systemPrompt: 'You are lilkagent.\n\n2026-12-23.project-assistant.v9',
    });

    await customTempFixture.service.ensureForProject('project-1');

    const patch = customTempFixture.updateExecute.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(patch.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
    expect('temperature' in patch).toBe(false);
  });

  it('grants work_browser_* permissions when not headless and Work Browser is available', async () => {
    delete process.env.LILKA_HEADLESS;
    const { service, grantedToolIds } = await createFixture(true);

    await service.ensureForProject('project-1');

    expect(grantedToolIds.has(`tool:${WORK_BROWSER_ALL_TOOLS[0]}`)).toBe(true);
    for (const toolName of WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES) {
      expect(grantedToolIds.has(`tool:${toolName}`)).toBe(true);
    }
  });

  it('skips work_browser_* permissions when LILKA_HEADLESS=true while preserving core skills and non-browser tools', async () => {
    process.env.LILKA_HEADLESS = 'true';
    const { service, grantedToolIds, grantedSkillIds } = await createFixture(true);

    await service.ensureForProject('project-1');

    for (const toolName of WORK_BROWSER_ALL_TOOLS) {
      expect(grantedToolIds.has(`tool:${toolName}`)).toBe(false);
    }
    for (const toolName of WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES) {
      expect(grantedToolIds.has(`tool:${toolName}`)).toBe(true);
    }
    expect(grantedSkillIds.size).toBeGreaterThan(0);
  });

  it('skips work_browser_* permissions when Work Browser bridge is unavailable', async () => {
    delete process.env.LILKA_HEADLESS;
    const { service, grantedToolIds } = await createFixture(false);

    await service.ensureForProject('project-1');

    for (const toolName of WORK_BROWSER_ALL_TOOLS) {
      expect(grantedToolIds.has(`tool:${toolName}`)).toBe(false);
    }
    for (const toolName of WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES) {
      expect(grantedToolIds.has(`tool:${toolName}`)).toBe(true);
    }
  });
});
