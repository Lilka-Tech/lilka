import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DOTAGENTS_SCRIPT_TOOLS, DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { SUBAGENT_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-subagent-tools.data';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';

describe('DotAgents script tool seeds (TS-first)', () => {
  it('ships a real TypeScript executor for every seeded tool (never a YAML-only stub)', () => {
    for (const tool of DOTAGENTS_SCRIPT_TOOLS) {
      expect(tool.entrypoint.endsWith('.ts')).toBe(true);
      expect(tool.source.trim().length).toBeGreaterThan(0);
      expect(tool.source).not.toMatch(/throw new Error\(['"]not implemented/i);
      expect(tool.definition).toMatchObject({ kind: 'script' });
    }
  });

  it('keeps unique tool identities per pack', () => {
    const keys = DOTAGENTS_SCRIPT_TOOLS.map((tool) => `${tool.packSlug}:${tool.slug}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('seeds every subagent verb as a bridge into the subagents capability', () => {
    const seeds = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'ai' && SUBAGENT_TOOL_SPECS.some((spec) => spec.slug === tool.slug));

    expect(seeds.map((tool) => tool.slug).sort()).toEqual(SUBAGENT_TOOL_SPECS.map((spec) => spec.slug).sort());
    for (const tool of seeds) {
      const executor = tool.definition.executor as { type?: string; capabilities?: string[]; entrypoint?: string };
      expect(executor.type).toBe('bridge');
      expect(executor.entrypoint).toBe(tool.entrypoint);
      expect(executor.capabilities).toContain('subagents');
      expect(tool.source).toContain('context.lilka.subagents.');
    }
  });

  it('declares the required arguments of each subagent verb', () => {
    const required = Object.fromEntries(SUBAGENT_TOOL_SPECS.map((spec) => [spec.slug, (spec.parameters.required as string[] | undefined) ?? []]));

    expect(required.spawn_subagent).toEqual(['prompt', 'systemPrompt']);
    expect(required.spawn_subagent_team).toEqual(['objective', 'suggestedTasks', 'leaderSystemPrompt']);
    expect(required.submit_result).toEqual(['result']);
    expect(required.message_subagent).toEqual(['subagentId', 'message']);
    expect(required.inspect_subagent_delivery).toEqual(['subagentId', 'receiptId']);
    expect(required.ask_parent).toEqual(['question']);
  });

  it('keeps execute as the only code_mode tool and moves the old ones to the code pack', () => {
    const codeMode = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'code_mode');

    expect(codeMode.map((tool) => tool.slug)).toEqual(['execute']);
    expect(codeMode[0].definition.executor).toMatchObject({ type: 'bridge', capabilities: ['code_mode'], direct: true });
    expect(codeMode[0].source).toContain('context.lilka.code_mode.run');
    for (const slug of ['run_js', 'run_python', 'render_html'])
      expect(DOTAGENTS_SCRIPT_TOOLS.some((tool) => tool.packSlug === 'code' && tool.slug === slug)).toBe(true);
  });

  it('publishes the dedicated harness-control pack with hook pack tools and renamed line slugs', () => {
    const harnessControl = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'harness-control');
    const harnessSlugs = new Set(harnessControl.map((tool) => tool.slug));

    for (const expected of [
      'get_harness_status',
      'list_agents',
      'create_agent',
      'list_lines',
      'get_line',
      'create_line',
      'update_line',
      'delete_line',
      'link_line_to_project',
      'unlink_line_from_project',
      'list_stations',
      'create_station',
      'create_parallel_station',
      'add_parallel_station',
      'set_station_sub_line',
      'update_station',
      'delete_station',
      'list_hook_packs',
      'create_hook_pack',
      'save_hook_pack_source',
      'save_pack_hook',
      'toggle_pack_hook',
      'delete_pack_hook',
      'link_global_hook_pack',
      'delete_hook_pack',
      'get_agent_hook_pack',
      'set_agent_hook_pack',
      'list_commands',
      'list_mcps',
      'list_triggers',
      'list_skills',
    ]) {
      expect(harnessSlugs.has(expected)).toBe(true);
    }

    // Legacy agency & step slugs must not be seeded anymore
    const allSlugs = new Set(DOTAGENTS_SCRIPT_TOOLS.map((tool) => tool.slug));
    for (const retired of [
      'list_agencies',
      'get_agency',
      'create_agency',
      'update_agency',
      'delete_agency',
      'link_agency_to_project',
      'list_tasks_by_agency',
      'list_steps',
      'create_step',
      'create_parallel_step',
      'add_parallel_step',
      'set_step_sub_agency',
      'update_step',
      'delete_step',
    ]) {
      expect(allSlugs.has(retired)).toBe(false);
    }
    expect(DOTAGENTS_SCRIPT_TOOLS.some((tool) => tool.packSlug === 'workspace' && tool.slug === 'list_tasks_by_line')).toBe(true);
  });

  describe('bootstrap into the agents home', () => {
    let directory: string;
    let previous: string | undefined;

    beforeAll(async () => {
      directory = await mkdtemp(join(tmpdir(), 'lilka-agents-home-'));
      previous = process.env.LILKA_AGENTS_HOME;
      process.env.LILKA_AGENTS_HOME = directory;
    });

    afterAll(async () => {
      if (previous === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previous;
      await rm(directory, { recursive: true, force: true });
    });

    it('publishes typed defineTool TS modules and stays idempotent without retiring user edits', async () => {
      const sdkSync = new DotAgentsSdkSyncService();
      await sdkSync.syncUserSdk(directory);
      const files = new DotAgentsToolFilesService({} as never, {} as never, sdkSync);

      await files.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: 'code_mode',
        slug: 'run_js',
        source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'run_js',
  description: 'retired',
  pack: 'code_mode',
  input: z.object({}),
  async execute() { return {}; },
});
`,
      });
      await new DotAgentsScriptToolsSeed(files).runBootstrap();

      const listed = await files.list(null);
      expect(listed.tools.find((tool) => tool.packSlug === 'code_mode' && tool.slug === 'run_js')).toBeUndefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'code' && tool.slug === 'run_js')?.definition.runtime).toBe('sandbox');
      const execute = listed.tools.find((tool) => tool.packSlug === 'code_mode' && tool.slug === 'execute');
      expect(execute?.definition.runtime).toBe('in-process');
      expect(execute?.definition.capabilities).toContain('code_mode');
      expect(execute?.source).toContain('context.lilka.code_mode.run');

      const inspect = listed.tools.find((tool) => tool.scope === 'user' && tool.slug === 'inspect_subagent_delivery');
      expect(inspect?.packSlug).toBe('ai');
      expect(inspect?.definition.runtime).toBe('in-process');
      expect(inspect?.source).toContain('context.lilka.subagents.inspectDelivery');

      for (const spec of SUBAGENT_TOOL_SPECS) {
        const tool = listed.tools.find((entry) => entry.scope === 'user' && entry.slug === spec.slug);
        expect(tool?.definition.runtime).toBe('in-process');
        expect(tool?.source).toContain('context.lilka.subagents.');
      }

      // Second bootstrap leaves user-editable copies in place.
      const before = listed.tools.find((tool) => tool.slug === 'inspect_subagent_delivery')?.source;
      await new DotAgentsScriptToolsSeed(files).runBootstrap();
      expect((await files.list(null)).tools.find((tool) => tool.slug === 'inspect_subagent_delivery')?.source).toBe(before);
    }, 30_000);
  });
});
