import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS, DotAgentsScriptToolsSeed, renderDefinedToolSource } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { SUBAGENT_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-subagent-tools.data';
import { DotAgentsSdkSyncService, importDotAgentsModule, registerDotAgentsModuleResolver } from '@/server/shared/dotagents';
import { isAsyncGeneratorFunction } from '@/server/shared/helpers/async-iterable.helper';
import type { AnyDefinedTool } from '@/shared/dotagents-sdk';

type SeededToolEntry = (typeof DOTAGENTS_SCRIPT_TOOLS)[number];

function requireSeed(bySlug: Map<string, SeededToolEntry>, slug: string): SeededToolEntry {
  const tool = bySlug.get(slug);
  expect(tool).toBeDefined();
  return tool!;
}

function findListedTool<T>(tools: T[], predicate: (tool: T) => boolean): T {
  const found = tools.find(predicate);
  expect(found).toBeDefined();
  return found!;
}

async function assertImportedSeedToolContracts(listedTools: Array<{ scope: string; slug: string; packSlug: string; absolutePath: string; definition: any }>) {
  const createHook = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === 'create_hook');
  expect(createHook.packSlug).toBe('harness-control');
  const createHookMod = await importDotAgentsModule<{ default: AnyDefinedTool }>(createHook.absolutePath);
  const createHookSchemaBytes = Buffer.byteLength(JSON.stringify(createHookMod.default.parametersJsonSchema), 'utf8');
  expect(createHookSchemaBytes).toBeGreaterThan(200);
  expect(createHookSchemaBytes).toBeLessThan(3_500);

  const createAgent = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === 'create_agent');
  const createAgentMod = await importDotAgentsModule<{ default: AnyDefinedTool }>(createAgent.absolutePath);
  expect((createAgentMod.default.parametersJsonSchema as Record<string, unknown>).additionalProperties).toBe(false);
  expect(
    createAgentMod.default.input.safeParse({
      name: 'Reviewer',
      description: 'Reviews code',
      systemPrompt: 'Be thorough',
      temperature: 0.2,
      hookPack: 'strict',
      skills: ['security'],
      mcpIds: ['github'],
      injectProjectMemory: true,
    }).success,
  ).toBe(true);
  expect(
    createAgentMod.default.input.safeParse({
      name: 'Reviewer',
      description: 'Reviews code',
      systemPrompt: 'Be thorough',
      unknownParam: 'should-fail',
    }).success,
  ).toBe(false);

  const createTask = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === 'create_task');
  expect(createTask.packSlug).toBe('workspace');
  expect(createTask.definition.runtime).toBe('in-process');
  expect(createTask.definition.directExpose).toBe(false);
  const createTaskMod = await importDotAgentsModule<{ default: AnyDefinedTool }>(createTask.absolutePath);
  expect(isAsyncGeneratorFunction(createTaskMod.default.execute)).toBe(true);

  const listAssignable = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === 'list_assignable_tools');
  expect(listAssignable.packSlug).toBe('harness-control');
  const listAssignableMod = await importDotAgentsModule<{ default: AnyDefinedTool }>(listAssignable.absolutePath);
  expect(listAssignableMod.default.name).toBe('list_assignable_tools');

  const createWorkflow = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === 'create_line_workflow');
  expect(createWorkflow.packSlug).toBe('harness-control');
  const createWorkflowMod = await importDotAgentsModule<{ default: AnyDefinedTool }>(createWorkflow.absolutePath);
  expect(
    createWorkflowMod.default.input.safeParse({
      name: 'FeatureDeliveryLine',
      description: 'End-to-end delivery',
      scope: 'global',
      stations: [{ name: 'Implement', agentName: 'Dev' }],
    }).success,
  ).toBe(true);

  for (const slug of ['get_line', 'update_line', 'delete_line'] as const) {
    const listed = findListedTool(listedTools, (tool) => tool.scope === 'user' && tool.slug === slug);
    const mod = await importDotAgentsModule<{ default: AnyDefinedTool }>(listed.absolutePath);
    expect(mod.default.input.safeParse({ id: 'engineering-delivery' }).success).toBe(true);
    expect(mod.default.input.safeParse({ lineId: 'engineering-delivery' }).success).toBe(true);
    const calls: unknown[][] = [];
    const mockCtx = {
      workspace: { projectId: 'proj-1', projectRoot: '/tmp', agentsRoot: '/tmp/.agents' },
      actor: { id: 'agent-1' },
      session: { conversationId: null, taskId: null, principal: null, toolCallId: null },
      signal: undefined,
      host: {
        agencies: {
          get: async (...args: unknown[]) => {
            calls.push(['get', ...args]);
            return { ok: true };
          },
          update: async (...args: unknown[]) => {
            calls.push(['update', ...args]);
            return { ok: true };
          },
          delete: async (...args: unknown[]) => {
            calls.push(['delete', ...args]);
            return { ok: true };
          },
        },
      },
    };
    await (mod.default.execute as (input: unknown, ctx: unknown) => Promise<unknown>)({ lineId: 'engineering-delivery' }, mockCtx);
    expect(calls).toHaveLength(1);
    if (slug === 'update_line') {
      expect(calls[0]).toEqual(['update', 'proj-1', { id: 'engineering-delivery' }]);
    } else {
      expect(calls[0]).toEqual([slug.replace('_line', ''), 'proj-1', 'engineering-delivery']);
    }
    await expect((mod.default.execute as (input: unknown, ctx: unknown) => Promise<unknown>)({}, mockCtx)).rejects.toThrow(/Either id or lineId is required/);
  }
}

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

  it('retires code_mode/execute and keeps run_js, run_python, render_html in the code pack', () => {
    const codeMode = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'code_mode');

    expect(codeMode).toEqual([]);
    expect(DOTAGENTS_SCRIPT_TOOLS.some((tool) => tool.slug === 'execute')).toBe(false);
    for (const slug of ['run_js', 'run_python', 'render_html'])
      expect(DOTAGENTS_SCRIPT_TOOLS.some((tool) => tool.packSlug === 'code' && tool.slug === slug)).toBe(true);
  });

  it('publishes the dedicated harness-control pack with list_assignable_tools, create_line_workflow, hook pack tools, and renamed line slugs', () => {
    const harnessControl = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'harness-control');
    const harnessSlugs = new Set(harnessControl.map((tool) => tool.slug));

    for (const expected of [
      'get_harness_status',
      'list_agents',
      'list_assignable_tools',
      'create_agent',
      'list_lines',
      'get_line',
      'create_line',
      'create_line_workflow',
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

    // Legacy agency, step, code_mode/execute, and colliding list_tools slugs must not be seeded anymore
    const allSlugs = new Set(DOTAGENTS_SCRIPT_TOOLS.map((tool) => tool.slug));
    for (const retired of [
      'execute',
      'list_tools',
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

    // Line tools work both with an active project and at ~/ (projectId === null)
    for (const slug of ['list_lines', 'get_line', 'create_line', 'create_line_workflow', 'update_line', 'delete_line']) {
      const seed = harnessControl.find((tool) => tool.slug === slug);
      expect(seed).toBeDefined();
      expect(seed!.source).not.toContain('Line operations require an active project');
    }

    // get_line, update_line, and delete_line accept both id and lineId as optional properties and bump seed_version to 5
    for (const slug of ['get_line', 'update_line', 'delete_line']) {
      const seed = harnessControl.find((tool) => tool.slug === slug);
      const params = seed!.definition.parameters as { properties?: Record<string, unknown>; required?: string[] };
      expect(params.properties?.id).toBeDefined();
      expect(params.properties?.lineId).toBeDefined();
      expect(params.required).toBeUndefined();
      expect(seed!.definition.executor).toMatchObject({ seed_version: 5 });
      expect(renderDefinedToolSource(seed!)).toContain('@lilka-seed-version: 5');
    }
  });

  it('upgrades installed workflow and station writers to the scoped harness contract', () => {
    const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));
    for (const slug of ['create_line_workflow', 'create_station', 'update_station', 'create_parallel_station', 'add_parallel_station']) {
      const source = renderDefinedToolSource(requireSeed(bySlug, slug));
      expect(source).toContain(`@lilka-seed-version: ${slug === 'create_line_workflow' ? 7 : 4}`);
      for (const field of ['stationConfig', 'harness', 'toolNames', 'skillNames', 'mcpNames', 'userMemory', 'projectMemory']) {
        expect(source).toContain(field);
      }
    }
  });

  it('exposes accurate schemas for create_task and task tools', () => {
    const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));

    const createTask = requireSeed(bySlug, 'create_task');
    expect(createTask.packSlug).toBe('workspace');
    expect(createTask.definition.executor).toMatchObject({ type: 'bridge', capabilities: ['tasks'], direct: false, seed_version: 8 });
    expect(String(createTask.definition.description ?? '')).toContain(
      'Call via execute_tools({ name: "create_task", args: { lineId, title, input } }) (single-tool mode, without code_mode: true).',
    );
    expect(String((createTask.definition.parameters as any).properties.input.description ?? '')).toContain('verbatim');
    expect(String(createTask.definition.description ?? '')).not.toContain('execute_tool ');
    expect(String(createTask.definition.description ?? '')).not.toContain('outside execute');
    expect(createTask.source).toContain('export default async function* execute');
    expect(createTask.source).toContain('context.lilka.tasks.create(');
    expect(createTask.source).toContain('context.abortSignal ?? context.signal');
    const createTaskParams = createTask.definition.parameters as any;
    expect(createTaskParams.required).toEqual(['input']);
    expect(createTaskParams.properties.title.type).toBe('string');
    expect(createTaskParams.properties.type.enum).toEqual(['agency', 'agent', 'command']);
    expect(createTaskParams.properties.lineId).toBeDefined();
    expect(createTaskParams.properties.agencyId).toBeDefined();
    expect(createTaskParams.properties.wait.type).toBe('boolean');
    expect(createTaskParams.properties.timeoutMs.type).toBe('number');
    expect(createTaskParams.properties.pollIntervalMs.type).toBe('number');
    expect(createTaskParams.properties.includeSteps.type).toBe('boolean');
    expect(createTaskParams.properties.includeComments.type).toBe('boolean');
    expect(createTaskParams.properties.workspaceStrategy.enum).toEqual(['new', 'inherit', 'fork']);

    const getTask = requireSeed(bySlug, 'get_task');
    const getTaskParams = getTask.definition.parameters as any;
    expect(getTaskParams.properties.id).toBeDefined();
    expect(getTaskParams.properties.taskId).toBeDefined();
    expect(getTaskParams.required).toBeUndefined();
    expect(getTask.source).toContain('context.lilka.tasks.get(input)');

    const waitForTaskParams = requireSeed(bySlug, 'wait_for_task').definition.parameters as any;
    expect(waitForTaskParams.properties.taskId).toBeDefined();
    expect(waitForTaskParams.properties.id).toBeDefined();
    expect(waitForTaskParams.required).toBeUndefined();

    const listCommentsParams = requireSeed(bySlug, 'list_task_comments').definition.parameters as any;
    expect(listCommentsParams.properties.taskId).toBeDefined();
    expect(listCommentsParams.properties.id).toBeDefined();
    expect(listCommentsParams.required).toBeUndefined();

    const postCommentsParams = requireSeed(bySlug, 'post_task_comments').definition.parameters as any;
    expect(postCommentsParams.properties.taskId).toBeDefined();
    expect(postCommentsParams.properties.id).toBeDefined();
    expect(postCommentsParams.required).toEqual(['body']);

    const listTasksByLineParams = requireSeed(bySlug, 'list_tasks_by_line').definition.parameters as any;
    expect(listTasksByLineParams.properties.lineId).toBeDefined();
    expect(listTasksByLineParams.properties.agencyId).toBeDefined();
    expect(listTasksByLineParams.required).toBeUndefined();
  });

  it('exposes strict schemas for create_agent, update_agent, and delete_agent', () => {
    const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));
    for (const slug of ['create_agent', 'update_agent'] as const) {
      const seed = requireSeed(bySlug, slug);
      const params = seed.definition.parameters as any;
      expect(params.additionalProperties).toBe(false);
      for (const field of [
        'toolIds',
        'toolNames',
        'temperature',
        'skillIds',
        'skills',
        'hookPack',
        'mcpIds',
        'injectProjectMemory',
        'injectUserMemory',
        'injectKnowledgeContext',
        'injectSkillMarkdown',
      ]) {
        expect(params.properties[field]).toBeDefined();
      }
      expect(renderDefinedToolSource(seed)).toContain('.strict()');
      expect(JSON.stringify(seed.definition)).toContain('list_assignable_tools');
      expect(JSON.stringify(seed.definition)).not.toContain('list_tools');
    }

    const deleteAgentParams = requireSeed(bySlug, 'delete_agent').definition.parameters as any;
    expect(deleteAgentParams.properties.force.type).toBe('boolean');
  });

  it('exposes accurate schemas and timeouts for await_process and run_shell', () => {
    const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));

    const awaitProcess = requireSeed(bySlug, 'await_process');
    expect(awaitProcess.definition.executor).toMatchObject({ seed_version: 2 });
    expect(awaitProcess.source).toContain('context.abortSignal ?? context.signal');
    expect((awaitProcess.definition.parameters as any).properties.timeoutMs).toBeDefined();

    const runShell = requireSeed(bySlug, 'run_shell');
    expect(runShell.packSlug).toBe('shell');
    expect(runShell.definition.tags).toEqual(['shell', 'system']);
    expect(runShell.definition.executor).toMatchObject({ timeout_ms: 1_800_000, seed_version: 5, in_process: true });
  });

  it('renders trusted core tools in-process, keeps untrusted/network/code tools sandboxed, and emits readOnly metadata', () => {
    const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));

    for (const inProcessSlug of ['file_read', 'file_write', 'run_shell', 'shell_ls', 'git_status', 'git_diff', 'run_validation', 'render_html']) {
      const rendered = renderDefinedToolSource(requireSeed(bySlug, inProcessSlug));
      expect(rendered).toContain('runtime: "in-process"');
    }

    for (const sandboxSlug of ['run_js', 'run_python', 'web_fetch', 'web_search']) {
      const rendered = renderDefinedToolSource(requireSeed(bySlug, sandboxSlug));
      expect(rendered).toContain('runtime: "sandbox"');
    }

    for (const readOnlySlug of [
      'file_read',
      'file_read_range',
      'file_list',
      'file_find',
      'file_stat',
      'file_diff',
      'shell_ls',
      'shell_cat',
      'shell_head',
      'shell_tail',
      'shell_grep',
      'shell_find',
      'shell_wc',
      'shell_which',
      'shell_echo',
      'shell_print_work_directory',
      'rtk_filter_text',
      'git_status',
      'git_diff',
      'git_log',
      'git_branch_list',
      'git_remote_list',
      'git_stash_list',
      'git_tag_list',
    ]) {
      const rendered = renderDefinedToolSource(requireSeed(bySlug, readOnlySlug));
      expect(rendered).toContain('readOnly: true');
    }

    for (const mutableSlug of ['run_shell', 'git_add', 'git_commit', 'git_push', 'run_validation']) {
      const rendered = renderDefinedToolSource(requireSeed(bySlug, mutableSlug));
      expect(rendered).toContain('readOnly: false');
    }

    // Verify readOnly propagation on filesystem tool definitions
    const customReadOnlyRendered = renderDefinedToolSource({
      slug: 'custom_fs_read',
      packSlug: 'filesystem',
      entrypoint: 'custom_fs_read.ts',
      definition: {
        schema: 1,
        kind: 'script',
        name: 'custom_fs_read',
        pack: 'filesystem',
        description: 'Read test',
        tags: ['filesystem'],
        read_only: true,
        executor: { type: 'script', runtime: 'typescript', in_process: true, entrypoint: 'custom_fs_read.ts', seed_version: 4 },
        parameters: { type: 'object', properties: {} },
      },
      source: 'export default async function execute() { return "ok"; }',
    });
    expect(customReadOnlyRendered).toContain('readOnly: true');
    expect(customReadOnlyRendered).toContain('runtime: "in-process"');
  });

  it('keeps rendered create_hook and legacy hook schemas compact without recursive $defs explosion', () => {
    for (const slug of ['create_hook', 'update_hook', 'validate_hook_draft', 'preview_effective_hooks', 'simulate_hook_draft']) {
      const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === slug);
      expect(seed).toBeDefined();
      const rendered = renderDefinedToolSource(seed!);
      expect(Buffer.byteLength(rendered, 'utf8')).toBeLessThan(4_000);
    }
  });

  it('returns deduplicated output from run_validation and preserves failure summaries on >8 KiB and >32 KiB test output', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-seed-exec-'));
    let spillPath: string | undefined;
    try {
      const bySlug = new Map(DOTAGENTS_SCRIPT_TOOLS.map((tool) => [tool.slug, tool]));
      const runJsPath = join(dir, 'run_js.ts');
      const runValidationPath = join(dir, 'run_validation.ts');
      await writeFile(runJsPath, bySlug.get('run_js')!.source, 'utf8');
      await writeFile(runValidationPath, bySlug.get('run_validation')!.source, 'utf8');

      const runJsMod = await import(runJsPath);
      const jsRes = await runJsMod.default({ code: 'console.log("hello-out"); console.error("hello-err");' });
      expect(jsRes.exitCode).toBe(0);
      expect(jsRes.stdout).toBe('hello-out');
      expect(jsRes.stderr).toBe('hello-err');
      expect(jsRes.output).toContain('hello-out');
      expect(jsRes.output).toContain('hello-err');

      const runValidationMod = await import(runValidationPath);
      const passRes = await runValidationMod.default({ command: 'echo ok-out && echo ok-err >&2' }, { projectRoot: dir });
      expect(passRes.passed).toBe(true);
      expect('stdout' in passRes).toBe(false);
      expect(passRes.stderr).toBe('ok-err');
      expect(passRes.output).toContain('ok-out');
      expect(passRes.output).toContain('ok-err');
      expect(passRes.truncated).toBe(false);

      const failRes = await runValidationMod.default({ command: 'echo bad-out && echo bad-err >&2 && exit 2' }, { projectRoot: dir });
      expect(failRes.passed).toBe(false);
      expect(failRes.exitCode).toBe(2);
      expect('stdout' in failRes).toBe(false);
      expect(failRes.stderr).toBe('bad-err');
      expect(failRes.output).toContain('bad-err');

      // >8 KiB test output preserves the failure summary at the end without head-only slicing
      const mediumCmd =
        'i=0; while [ $i -lt 220 ]; do printf "PASS test_case_%04d_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\\n" "$i"; i=$((i+1)); done; printf "FAIL_SUMMARY_8K: expected 42 received 0\\n"; exit 1';
      const mediumFail = await runValidationMod.default({ command: mediumCmd }, { projectRoot: dir });
      expect(mediumFail.passed).toBe(false);
      expect(mediumFail.exitCode).toBe(1);
      expect(mediumFail.output).toContain('FAIL_SUMMARY_8K: expected 42 received 0');
      expect('stdout' in mediumFail).toBe(false);

      // >32 KiB test output applies head+tail truncation at 16 KiB, spills full log, and preserves failure tail
      const largeCmd =
        'printf "RUN_HEADER_START\\n"; i=0; while [ $i -lt 900 ]; do printf "PASS test_case_%04d_yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy\\n" "$i"; i=$((i+1)); done; printf "FAIL_SUMMARY_TAIL: 1 failed, 900 passed\\n"; exit 1';
      const largeFail = await runValidationMod.default({ command: largeCmd }, { projectRoot: dir });
      spillPath = largeFail.fullOutputPath;
      expect(largeFail.passed).toBe(false);
      expect(largeFail.exitCode).toBe(1);
      expect(largeFail.truncated).toBe(true);
      expect(largeFail.fullOutputPath).toBeTruthy();
      expect(largeFail.output).toContain('RUN_HEADER_START');
      expect(largeFail.output).toContain('FAIL_SUMMARY_TAIL: 1 failed, 900 passed');
      expect('stdout' in largeFail).toBe(false);
      expect(Buffer.byteLength(JSON.stringify(largeFail), 'utf8')).toBeLessThan(24 * 1024);

      const spilled = await readFile(largeFail.fullOutputPath!, 'utf8');
      expect(spilled).toContain('RUN_HEADER_START');
      expect(spilled).toContain('test_case_0450_');
      expect(spilled).toContain('FAIL_SUMMARY_TAIL: 1 failed, 900 passed');
    } finally {
      if (spillPath) await rm(spillPath, { force: true });
      await rm(dir, { recursive: true, force: true });
    }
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
      await files.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: 'code_mode',
        slug: 'execute',
        source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'execute',
  description: 'retired top-level execute',
  pack: 'code_mode',
  input: z.object({ code: z.string() }),
  async execute() { return {}; },
});
`,
      });
      await files.savePackSource({
        scope: 'user',
        projectId: null,
        slug: 'code_mode',
        source: `import { defineToolPack } from '@dotagents/sdk';
import tool_0 from './execute';
export default defineToolPack({ name: 'code_mode', description: 'retired', tools: [tool_0] });
`,
      });
      await files.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: 'harness-control',
        slug: 'list_tools',
        source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'list_tools',
  description: 'retired colliding slug',
  pack: 'harness-control',
  input: z.object({}),
  async execute() { return {}; },
});
`,
      });
      await files.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: 'system',
        slug: 'run_shell',
        source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'run_shell',
  description: 'retired',
  pack: 'system',
  input: z.object({}),
  async execute() { return {}; },
});
`,
      });
      await new DotAgentsScriptToolsSeed(files).runBootstrap();

      const listed = await files.list(null);
      expect(listed.tools.find((tool) => tool.packSlug === 'code_mode' && tool.slug === 'execute')).toBeUndefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'code_mode' && tool.slug === 'run_js')).toBeUndefined();
      expect(listed.packs.find((pack) => pack.slug === 'code_mode')).toBeUndefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'harness-control' && tool.slug === 'list_tools')).toBeUndefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'harness-control' && tool.slug === 'list_assignable_tools')).toBeDefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'harness-control' && tool.slug === 'create_line_workflow')).toBeDefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'system' && tool.slug === 'run_shell')).toBeUndefined();
      expect(listed.tools.find((tool) => tool.packSlug === 'shell' && tool.slug === 'run_shell')).toBeDefined();
      expect(findListedTool(listed.tools, (tool) => tool.packSlug === 'code' && tool.slug === 'run_js').definition.runtime).toBe('sandbox');

      const inspect = findListedTool(listed.tools, (tool) => tool.scope === 'user' && tool.slug === 'inspect_subagent_delivery');
      expect(inspect.packSlug).toBe('ai');
      expect(inspect.definition.runtime).toBe('in-process');
      expect(inspect.source).toContain('context.lilka.subagents.inspectDelivery');

      registerDotAgentsModuleResolver();
      await assertImportedSeedToolContracts(listed.tools);

      for (const spec of SUBAGENT_TOOL_SPECS) {
        const tool = findListedTool(listed.tools, (entry) => entry.scope === 'user' && entry.slug === spec.slug);
        expect(tool.definition.runtime).toBe('in-process');
        expect(tool.source).toContain('context.lilka.subagents.');
      }

      // Second bootstrap leaves user-editable copies in place.
      const before = inspect.source;
      await new DotAgentsScriptToolsSeed(files).runBootstrap();
      const after = findListedTool((await files.list(null)).tools, (tool) => tool.slug === 'inspect_subagent_delivery');
      expect(after.source).toBe(before);

      // In-process file_read executes in <10ms without spawning Bun or calling contextFactory.build()
      const registered = new Map<string, ToolDefinition>();
      const registry = {
        get: (name: string) => registered.get(name),
        register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
      } as never;
      let contextBuildCalls = 0;
      const contextFactory = {
        build: async () => {
          contextBuildCalls += 1;
          throw new Error('contextFactory.build should not be called for pure in-process file_read');
        },
      } as never;
      const loader = new DotAgentsToolLoaderService(
        { info() {}, warn() {} } as never,
        files,
        new DotAgentsScriptRunnerService(),
        registry,
        { build: () => ({}) } as never,
        contextFactory,
        sdkSync,
      );
      await loader.loadUserScriptTools();

      const fileReadDef = registered.get('file_read');
      expect(fileReadDef).toBeDefined();
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-inprocess-read-'));
      const spawnSpy = spyOn(Bun, 'spawn');
      try {
        await writeFile(join(workspace, 'hello.txt'), 'fast in-process read', 'utf8');
        // Warm call + measured call
        const first = await fileReadDef!.execute!({ path: 'hello.txt' }, undefined, { workspacePath: workspace });
        expect(first).toContain('fast in-process read');

        const startMs = performance.now();
        const second = await fileReadDef!.execute!({ path: 'hello.txt' }, undefined, { workspacePath: workspace });
        const elapsedMs = performance.now() - startMs;

        expect(second).toContain('fast in-process read');
        expect(elapsedMs).toBeLessThan(10);
        expect(spawnSpy).not.toHaveBeenCalled();
        expect(contextBuildCalls).toBe(0);
      } finally {
        spawnSpy.mockRestore();
        await rm(workspace, { recursive: true, force: true });
      }

      // TTL debounce skips repeated root DB lookups and large-directory walks until invalidated
      const ttlProjectRoot = await mkdtemp(join(tmpdir(), 'lilka-loader-ttl-'));
      try {
        const packDir = join(ttlProjectRoot, '.agents', 'tools', 'many');
        await mkdir(packDir, { recursive: true });
        for (let i = 0; i < 18; i += 1) {
          await writeFile(
            join(packDir, `tool_${i}.ts`),
            `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'tool_${i}',
  description: 'Tool ${i}',
  pack: 'many',
  runtime: 'in-process',
  input: z.object({}),
  async execute() { return ${i}; },
});
`,
            'utf8',
          );
        }
        let rootLookups = 0;
        const projectId = '00000000-0000-4000-8000-0000000000de';
        const ttlFiles = new DotAgentsToolFilesService(
          {
            getRepository: () => ({
              findOneBy: async () => {
                rootLookups += 1;
                return { id: projectId, localFolderPath: ttlProjectRoot, harnessSharingEnabled: false, harnessAdoptionStatus: 'not_checked' };
              },
            }),
          } as never,
          { values: () => [] } as never,
          sdkSync,
        );
        const listSpy = spyOn(ttlFiles, 'listProjectTools');
        const ttlLoader = new DotAgentsToolLoaderService(
          { info() {}, warn() {} } as never,
          ttlFiles,
          new DotAgentsScriptRunnerService(),
          { get: () => undefined, register: () => {} } as never,
          { build: () => ({}) } as never,
          undefined,
          sdkSync,
        );

        const firstLoad = await ttlLoader.loadProjectToolDefinitionsIfChanged(projectId);
        expect(firstLoad.tools.size).toBe(18);
        const lookupsAfterFirst = rootLookups;
        const listsAfterFirst = listSpy.mock.calls.length;

        // Burst of 5 calls within TTL hits cache without re-querying DB or re-scanning disk
        for (let i = 0; i < 5; i += 1) {
          const hit = await ttlLoader.loadProjectToolDefinitionsIfChanged(projectId, firstLoad.fingerprint);
          expect(hit.changed).toBe(false);
          expect(hit.tools.size).toBe(18);
        }
        expect(rootLookups).toBe(lookupsAfterFirst);
        expect(listSpy.mock.calls.length).toBe(listsAfterFirst);

        // Explicit invalidation forces a fresh lookup & scan
        ttlLoader.invalidateProjectToolsCache(projectId);
        const afterInvalidate = await ttlLoader.loadProjectToolDefinitionsIfChanged(projectId, firstLoad.fingerprint);
        expect(afterInvalidate.changed).toBe(true);
        expect(rootLookups).toBeGreaterThan(lookupsAfterFirst);
      } finally {
        await rm(ttlProjectRoot, { recursive: true, force: true });
      }
    }, 30_000);
  });
});
