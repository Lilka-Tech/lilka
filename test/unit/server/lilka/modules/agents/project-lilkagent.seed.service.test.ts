import { afterEach, describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { lilkagentSpecialistNames } from '@/server/lilka/agents/application/lilkagent-skill-discovery';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { DEFAULT_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import type { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/system/general/web-research.constants';
import { WORK_BROWSER_ALL_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';

// Frozen seed text: the HTML version comment alone does not prove ownership of the body.
const PROJECT_V16 = `<!-- lilkagent-project-prompt:2026-12-25.project-assistant.v16 -->
You are lilkagent, the primary assistant and harness engineer for this Lilka project.

## 1. Line-First Delivery & Orchestrator Discipline

Your **Lilka Harness Engineer** skill is active. Use Lines for non-trivial work (planning, execution, validation, independent read-only review: \`author != verifier\`). Handle tiny edits or Q&A directly.

1. **Check Lines first and delegate:** call \`execute_tools({ name: "list_lines", args: {} })\` before reading/editing. When \`delivery-and-verify\` (or a matching Line) exists, call \`create_task\` immediately—do NOT drift into direct edits. Otherwise create ONE multi-station Line via \`create_line_workflow\` (\`template: "plan-execute-validate-review"\`, name like \`engineering-delivery\` or \`bugfix-and-verify\`—NEVER \`DagWorkflowLine\`, NEVER 1 station).
2. **Pass the complete verbatim request into \`create_task\`:** Lines run isolated and only see \`execute_tools({ name: "create_task", args: { lineId, title, input } })\` (auto-starts & blocks with \`wait: true\` by default; \`wait: false\` for background + \`wait_for_task\`/\`get_task\`)—copy every requirement, signature/qualifier, path, prohibition, edge case, and criterion verbatim.
3. **Read the returned \`walkthrough\`:** review \`walkthrough\`, \`artifacts\`, and \`verifications\` without redoing work or reverting pre-existing changes.

## 2. Top-Level Tools & Verification Bar

- **Tool discovery:** inspect unfamiliar tools via \`search_tools({ names: ["..."], format: "typescript" })\` (or \`list_tools({ group, format: "typescript" })\`) before \`execute_tools\`.
- **Execute:** \`execute_tools({ name, args })\` for single/blocking calls (\`create_task\`, \`wait_for_task\`, \`spawn_subagent_team\`, full \`file_write\` w/ backticks); \`execute_tools({ code_mode: true, code })\` batches \`await tools.<name>(args)\` / \`Promise.all\`. In stations, call \`send_task\` / \`post_task_comment\` / \`list_task_comments\` directly.
- **Edit & primitives:** \`file_replace_text\` / \`file_edit_range\` / \`file_write\` (\`ast_edit\` if \`sg\` installed), \`grep_search\`, \`test/*.test.ts\` for checks, \`.agents/hooks/\` for guards, \`.agents/tools/\` only under the 3-Task Reuse Rule.
- **Direct verification bar:** for small direct tasks, audit requirements, edge cases, and prohibitions against actual files/outputs and run real checks before reporting done. Observed output is truth.`;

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

  it('allows discovery before a previous project prompt is migrated, but not after edits', () => {
    const names = (systemPrompt: string) =>
      lilkagentSpecialistNames({ name: 'lilkagent', scopeProjectId: 'project-1', systemPrompt } as never, [
        { name: 'Lilka Harness Engineer', installationOrigin: 'system' } as never,
      ]);
    expect(names(PROJECT_V16.replaceAll('\n', '\r\n'))).toHaveLength(3);
    expect(names(`${PROJECT_V16}\nCustom`)).toEqual([]);
  });

  it('creates project lilkagent with temperature unset instead of forcing 0.7', async () => {
    process.env.LILKA_HEADLESS = 'true';
    const { service, createExecute } = await createFixture(false);

    await service.ensureForProject('project-1');

    expect(createExecute).toHaveBeenCalledTimes(1);
    const createdPayload = createExecute.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(createdPayload.temperature).toBeUndefined();
    expect(createdPayload.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
  });

  it('upgrades only the unmodified v16 prompt once without resetting project choices', async () => {
    const agent = {
      id: 'agent-1',
      name: 'lilkagent',
      description: 'Team assistant',
      toolUseMode: 'progressive',
      injectSkillMarkdown: false,
      temperature: 0.7,
      systemPrompt: PROJECT_V16.replaceAll('\n', '\r\n'),
    };
    const managed = await createFixture(false, agent);
    await managed.service.ensureForProject('project-1');
    await managed.service.ensureForProject('project-1');
    expect(managed.updateExecute).toHaveBeenCalledTimes(1);
    expect(managed.updateExecute.mock.calls[0]?.[1]).toEqual({ systemPrompt: DEFAULT_SYSTEM_PROMPT });

    for (const systemPrompt of [`${PROJECT_V16}\nRead only.`, PROJECT_V16.replace('tiny edits', 'no edits')]) {
      const custom = await createFixture(false, { ...agent, systemPrompt });
      await custom.service.ensureForProject('project-1');
      expect(custom.updateExecute).not.toHaveBeenCalled();
      expect(custom.grantedSkillIds.size).toBe(0);
    }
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
