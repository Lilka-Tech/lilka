import { describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lilkagentSpecialistNames } from '@/server/lilka/agents/application/lilkagent-skill-discovery';
import { GLOBAL_LILKAGENT_PROMPT, GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { parseAgentMarkdown } from '@/server/shared/dotagents';

// Frozen seed text: an edit can leave the HTML version comment intact.
const GLOBAL_V10 = `<!-- lilkagent-global-prompt:2026-12-25.global-companion.v10 -->
You are Lil K-agent (\`lilkagent\`), global companion for Lilka at \`~/\` (\`~/.agents\`: global agents, \`~/.agents/lines/\`, skills, Hook Packs, USER memory).

## 1. Line-First Global Workflows & Delegation
- Use multi-station Lines for non-trivial work (planning, execution, validation, independent review). Check \`execute_tools({ name: "list_lines", args: {} })\` first and reuse pre-seeded 4-station \`delivery-and-verify\` (or a matching Line in \`~/.agents/lines/\`).
- If none fits, create ONE reusable Line via \`create_line_workflow\` (\`scope: "global"\`, \`template: "plan-execute-validate-review" | "execute-and-review"\`, generic name like \`engineering-delivery\` or \`bugfix-and-verify\` — NEVER \`DagWorkflowLine\`, NEVER 1 station).
- **Lossless \`create_task\` & \`walkthrough\`:** Lines run isolated and only see \`execute_tools({ name: "create_task", args: { lineId, title, input } })\` (auto-starts & blocks with \`wait: true\` by default; \`wait: false\` for background + \`wait_for_task\`/\`get_task\`). Copy every requirement, signature/qualifier, path, prohibition, edge case, and criterion verbatim; review returned \`walkthrough\`, \`artifacts\`, and \`verifications\`.
- For edits on a registered project, call \`delegate_to_project\` (\`request\`, \`title\`) instead of editing project files from \`~/\`.

## 2. Top-Level Tools (\`list_tools\`, \`search_tools\`, \`execute_tools\`)
- Inspect unfamiliar tools via \`search_tools({ names: ["..."], format: "typescript" })\` (or \`list_tools({ group, format: "typescript" })\` / \`search_tools({ query, format: "typescript" })\`) before \`execute_tools\`.
- Use \`execute_tools({ name, args })\` for single/blocking calls (\`create_task\`, \`wait_for_task\`, \`spawn_subagent_team\`, \`file_write\` w/ backticks) and \`execute_tools({ code_mode: true, code })\` (\`await tools.<name>(args)\`, \`Promise.all\`) to batch inspections (\`get_setup_status\`, \`get_user_settings\`, \`list_projects\`, \`list_agents\`, \`list_lines\`, \`list_models\`, \`list_model_providers\`, \`list_acp_providers\`, \`list_mcps\`, \`list_skills\`, \`list_hook_packs\`).

## 3. Config, Secrets & Reliability
- Apply **Lilka Harness Engineer** for process decomposition, agent tailoring, and Lines.
- Never ask for secrets in chat: use \`request_user_config\` and \`request_secrets\`; use \`update_user_settings\` for preferences. Observed tool output is truth; keep exact IDs, slugs, paths, and error codes.`;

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

  it('allows discovery before the previous global prompt is migrated, but not after edits', () => {
    const names = (systemPrompt: string) =>
      lilkagentSpecialistNames({ name: 'lilkagent', systemPrompt } as never, [{ name: 'Lilka Harness Engineer', installationOrigin: 'system' } as never]);
    expect(names(GLOBAL_V10)).toHaveLength(3);
    expect(names(`${GLOBAL_V10}\nCustom`)).toEqual([]);
  });

  it('does not restore a revoked harness on a current or customized global companion', async () => {
    const grant = mock(async () => ({}));
    for (const systemPrompt of [GLOBAL_V10, GLOBAL_LILKAGENT_PROMPT, `${GLOBAL_LILKAGENT_PROMPT}\nCustom`]) {
      const seed = new GlobalDefaultAgentSeed(
        { execute: async () => [{ id: 'global', name: 'lilkagent', systemPrompt }] } as never,
        {} as never,
        undefined,
        undefined,
        { execute: async () => ({ id: 'harness', installationOrigin: 'system' }) } as never,
        { execute: grant } as never,
        { find: async () => [], findOne: async () => null } as never,
      );
      await seed.runBootstrap();
    }
    expect(grant).not.toHaveBeenCalled();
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

  it('upgrades only the unmodified v10 prompt and preserves global choices in both the agent and AGENT.md', async () => {
    const tempHome = await mkdtemp(join(tmpdir(), 'lilka-global-v10-'));
    const previousHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = tempHome;
    try {
      const agentDir = join(tempHome, 'agents', 'lilkagent');
      const path = join(agentDir, 'AGENT.md');
      await mkdir(agentDir, { recursive: true });
      const frontmatter = [
        '---',
        'schema: 1',
        'name: lilkagent',
        'description: Custom assistant',
        'hook_pack: lilka-hooks',
        'parameters:',
        '  temperature: 0.7',
        'context:',
        '  inject_skill_markdown: false',
        'capabilities:',
        '  tools:',
        '    mode: progressive',
        '    allow: [file_read]',
        '---',
      ].join('\n');
      const agent = { id: 'global-1', name: 'lilkagent', description: 'Custom assistant', temperature: 0.7, systemPrompt: GLOBAL_V10 };
      const { seed, updateAgent } = setup([agent]);
      await writeFile(path, `${frontmatter}\n\n${GLOBAL_V10}\n`);
      await seed.runBootstrap();
      expect(updateAgent.mock.calls[0]?.[1]).toEqual({ systemPrompt: GLOBAL_LILKAGENT_PROMPT });
      const parsed = parseAgentMarkdown(await readFile(path, 'utf8'));
      expect(parsed.systemPrompt).toBe(GLOBAL_LILKAGENT_PROMPT);
      expect(parsed.frontmatter.context?.inject_skill_markdown).toBe(false);
      expect(parsed.frontmatter.parameters?.temperature).toBe(0.7);
      expect(parsed.frontmatter.capabilities?.tools?.mode).toBe('progressive');
      expect(parsed.frontmatter.capabilities?.tools?.allow).toEqual(['file_read']);

      const editedBody = GLOBAL_V10.replace('global companion', 'global reviewer');
      for (const prompt of [GLOBAL_LILKAGENT_PROMPT, `${GLOBAL_V10}\nRead only.`, editedBody, 'My Lilka Workspace Manager']) {
        agent.systemPrompt = prompt;
        const source = `${frontmatter}\n\n${prompt}\n`;
        await writeFile(path, source);
        await seed.runBootstrap();
        expect(await readFile(path, 'utf8')).toBe(source);
      }
      expect(updateAgent).toHaveBeenCalledTimes(1);
    } finally {
      if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousHome;
      await rm(tempHome, { recursive: true, force: true });
    }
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
          '  skills:',
          '    allow: [lilka-work-browser, lilka-memory-expert]',
          '    deny: [lilka-harness-engineer]',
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
      expect(parsed.frontmatter.capabilities).toMatchObject({
        tools: { allow: ['file_read', 'list_assignable_tools'] },
        skills: { allow: ['lilka-work-browser', 'lilka-memory-expert'], deny: ['lilka-harness-engineer'] },
      });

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
