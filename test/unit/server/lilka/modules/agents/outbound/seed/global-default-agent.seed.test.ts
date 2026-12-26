import { describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GLOBAL_LILKAGENT_PROMPT, GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { parseAgentMarkdown } from '@/server/shared/dotagents';

function setup(
  agents: { id?: string; name: string; scopeProjectId?: string | null; systemPrompt?: string; temperature?: number | null }[],
  dataSource?: unknown,
) {
  const createAgent = mock(async (input: unknown) => input);
  const updateAgent = mock(async (_id: string, patch: unknown) => patch);
  const seed = new GlobalDefaultAgentSeed(
    { execute: async () => agents } as never,
    { execute: createAgent } as never,
    dataSource as never,
    { execute: updateAgent } as never,
  );
  return { seed, createAgent, updateAgent };
}

describe('GlobalDefaultAgentSeed', () => {
  it('keeps the existing global lilkagent', async () => {
    const { seed, createAgent } = setup([{ name: 'lilkagent', scopeProjectId: null }]);
    await seed.runBootstrap();
    expect(createAgent).not.toHaveBeenCalled();
  });

  it('creates one global agent without default temperature 0.7 when only project-scoped copies exist', async () => {
    const { seed, createAgent } = setup([{ name: 'lilkagent', scopeProjectId: 'project-1' }]);
    await seed.runBootstrap();
    expect(createAgent).toHaveBeenCalledWith(expect.objectContaining({ name: 'lilkagent', scopeType: 'global', scopeProjectId: null }), {
      nativeIdentityMigration: true,
    });
    const payload = createAgent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.temperature).toBeUndefined();
  });

  it('creates the global agent on a fresh installation with temperature unset', async () => {
    const { seed, createAgent } = setup([]);
    await seed.runBootstrap();
    expect(createAgent).toHaveBeenCalledTimes(1);
    const payload = createAgent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.temperature).toBeUndefined();
  });

  it('clears legacy temperature 0.7 during managed prompt upgrade while preserving explicit custom temperatures', async () => {
    const legacyPrompt = '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->\nOld prompt';
    const { seed, updateAgent } = setup([{ id: 'global-1', name: 'lilkagent', scopeProjectId: null, temperature: 0.7, systemPrompt: legacyPrompt }]);
    await seed.runBootstrap();

    expect(updateAgent).toHaveBeenCalledWith(
      'global-1',
      expect.objectContaining({
        systemPrompt: GLOBAL_LILKAGENT_PROMPT,
        injectSkillMarkdown: true,
        temperature: null,
      }),
      { nativeIdentityMigration: true },
    );

    const custom = setup([{ id: 'global-2', name: 'lilkagent', scopeProjectId: null, temperature: 0.2, systemPrompt: legacyPrompt }]);
    await custom.seed.runBootstrap();
    const patch = custom.updateAgent.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(patch.systemPrompt).toBe(GLOBAL_LILKAGENT_PROMPT);
    expect('temperature' in patch).toBe(false);
  });

  it('reprojects AGENT.md with inject_skill_markdown=true, strips legacy temperature 0.7, and removes retired execute/list_tools slugs', async () => {
    const tempHome = await mkdtemp(join(tmpdir(), 'lilka-global-seed-reproject-'));
    const previousHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = tempHome;
    try {
      const lilkagentDir = join(tempHome, 'agents', 'lilkagent');
      await mkdir(lilkagentDir, { recursive: true });
      await writeFile(
        join(lilkagentDir, 'AGENT.md'),
        [
          '---',
          'schema: 1',
          'name: lilkagent',
          'parameters:',
          '  temperature: 0.7',
          'context:',
          '  inject_skill_markdown: false',
          'capabilities:',
          '  tools:',
          '    allow:',
          '      - file_read',
          '      - execute',
          '      - list_tools',
          '      - list_assignable_tools',
          '---',
          '',
          '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->',
          'Legacy managed v3 prompt',
          '',
        ].join('\n'),
        'utf8',
      );

      const { seed } = setup([
        {
          id: 'global-1',
          name: 'lilkagent',
          scopeProjectId: null,
          temperature: 0.7,
          systemPrompt: '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->\nLegacy managed v3 prompt',
        },
      ]);
      await seed.runBootstrap();

      const raw = await readFile(join(lilkagentDir, 'AGENT.md'), 'utf8');
      const parsed = parseAgentMarkdown(raw);
      expect(parsed.systemPrompt).toBe(GLOBAL_LILKAGENT_PROMPT);
      expect(parsed.frontmatter.parameters?.temperature).toBeUndefined();
      expect(raw).not.toContain('temperature: 0.7');
      expect(raw).not.toContain('inject_skill_markdown: false');
      expect(parsed.frontmatter.context?.inject_skill_markdown ?? true).toBe(true);
      expect(parsed.frontmatter.capabilities?.tools?.allow).toEqual(['file_read', 'list_assignable_tools']);

      // Preserves sibling parameters (e.g. top_p) while stripping legacy temperature: 0.7
      await writeFile(
        join(lilkagentDir, 'AGENT.md'),
        [
          '---',
          'schema: 1',
          'name: lilkagent',
          'parameters:',
          '  temperature: 0.7',
          '  top_p: 0.9',
          '---',
          '',
          '<!-- lilkagent-global-prompt:2026-12-22.global-companion.v3 -->',
          'Legacy managed v3 prompt',
          '',
        ].join('\n'),
        'utf8',
      );
      await seed.runBootstrap();
      const parsedSibling = parseAgentMarkdown(await readFile(join(lilkagentDir, 'AGENT.md'), 'utf8'));
      expect(parsedSibling.frontmatter.parameters?.temperature).toBeUndefined();
      expect(parsedSibling.frontmatter.parameters?.top_p).toBe(0.9);
    } finally {
      if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousHome;
      await rm(tempHome, { recursive: true, force: true });
    }
  });

  it('removes retired seeded system agents on bootstrap', async () => {
    const queries: string[] = [];
    const deletedFilters: unknown[] = [];
    const deleteRepo = mock(async (filter: unknown) => {
      deletedFilters.push(filter);
    });
    const fakeDataSource = {
      isInitialized: true,
      getRepository: () => ({
        find: async () => [{ id: 'retired-1' }, { id: 'retired-2' }],
      }),
      transaction: async (cb: (manager: unknown) => Promise<unknown>) =>
        cb({
          query: async (sql: string) => {
            queries.push(sql);
          },
          getRepository: () => ({ delete: deleteRepo }),
        }),
    };

    const { seed } = setup([{ name: 'lilkagent', scopeProjectId: null }], fakeDataSource);
    await seed.runBootstrap();

    expect(queries.some((sql) => sql.startsWith('UPDATE step_entity SET agentId = NULL'))).toBe(true);
    expect(deleteRepo).toHaveBeenCalledTimes(1);
    expect(deletedFilters).toHaveLength(1);
  });
});
