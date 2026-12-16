import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';

const logger = { info() {}, warn() {} } as never;

let sandbox: string;
let previousHome: string | undefined;
let files: DotAgentsToolFilesService;
let sdkSync: DotAgentsSdkSyncService;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), 'lilka-tool-loader-'));
  previousHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = join(sandbox, 'agents');
  sdkSync = new DotAgentsSdkSyncService();
  await sdkSync.syncUserSdk(process.env.LILKA_AGENTS_HOME);
  files = new DotAgentsToolFilesService({ getRepository: () => ({ findOneBy: async () => null }) } as never, { values: () => [] } as never, sdkSync);
});

afterEach(async () => {
  if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = previousHome;
  await rm(sandbox, { recursive: true, force: true });
});

it('registers DotAgents TS sandbox tools and executes their TypeScript', async () => {
  await files.saveToolSource({
    scope: 'user',
    projectId: null,
    packSlug: 'code_mode',
    slug: 'run_js',
    source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'run_js',
  description: 'Run JavaScript',
  pack: 'code_mode',
  runtime: 'sandbox',
  input: z.object({ value: z.number() }),
  async execute(input) {
    return { doubled: Number(input.value) * 2 };
  },
});
`,
  });

  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;

  const loaded = await new DotAgentsToolLoaderService(
    logger,
    files,
    new DotAgentsScriptRunnerService(),
    registry,
    { build: () => ({}) } as never,
    undefined,
    sdkSync,
  ).loadUserScriptTools();

  expect(loaded.loaded).toEqual(['run_js']);
  const definition = registered.get('run_js')!;
  expect(definition.dotAgentsManaged).toBe(true);
  expect(definition.group).toBe('code_mode');
  expect(await definition.execute!({ value: 21 })).toEqual({ doubled: 42 });
});

it('keeps a native tool with the same name and ignores legacy YAML files', async () => {
  await mkdir(join(process.env.LILKA_AGENTS_HOME!, 'tools', 'code_mode'), { recursive: true });
  await writeFile(join(process.env.LILKA_AGENTS_HOME!, 'tools', 'code_mode', 'legacy_only.yaml'), 'schema: 1\nkind: script\nname: legacy_only\n');
  await files.saveToolSource({
    scope: 'user',
    projectId: null,
    packSlug: 'code_mode',
    slug: 'run_js',
    source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'run_js',
  description: 'Duplicate of native',
  pack: 'code_mode',
  input: z.object({}),
  async execute() { return {}; },
});
`,
  });

  const registered = new Map<string, ToolDefinition>([['run_js', { name: 'run_js', description: 'native', group: 'code_mode', parametersSchema: {} }]]);
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;

  const loaded = await new DotAgentsToolLoaderService(
    logger,
    files,
    new DotAgentsScriptRunnerService(),
    registry,
    { build: () => ({}) } as never,
    undefined,
    sdkSync,
  ).loadUserScriptTools();

  expect(loaded.loaded).toEqual([]);
  expect(loaded.skipped).toEqual(['run_js']);
  expect(registered.get('run_js')?.description).toBe('native');
});

it('registers in-process capability tools with only their declared capabilities', async () => {
  await files.saveToolSource({
    scope: 'user',
    projectId: null,
    packSlug: 'skills',
    slug: 'search_skills',
    source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'search_skills',
  description: 'Search skills',
  pack: 'skills',
  runtime: 'in-process',
  capabilities: ['skills'] as const,
  input: z.object({ query: z.string() }),
  async execute(input, ctx) {
    return {
      query: input.query,
      projectId: ctx.workspace.projectId,
      found: await ctx.host.skills.search(input),
    };
  },
});
`,
  });

  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;
  const capabilities = {
    build: (granted: string[]) => ({ skills: { search: async (input: unknown) => ({ echoed: input, granted }) } }),
  } as never;

  const loaded = await new DotAgentsToolLoaderService(
    logger,
    files,
    new DotAgentsScriptRunnerService(),
    registry,
    capabilities,
    undefined,
    sdkSync,
  ).loadUserScriptTools();

  expect(loaded.loaded).toEqual(['search_skills']);
  expect(await registered.get('search_skills')!.execute!({ query: 'sql' }, undefined, { projectId: 'project-a' })).toEqual({
    query: 'sql',
    projectId: 'project-a',
    found: { echoed: { query: 'sql' }, granted: ['skills'] },
  });
});

it('marks directExpose tools as directly exposed and forwards call options', async () => {
  await files.saveToolSource({
    scope: 'user',
    projectId: null,
    packSlug: 'code_mode',
    slug: 'execute',
    source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'execute',
  description: 'Run code',
  pack: 'code_mode',
  runtime: 'in-process',
  directExpose: true,
  input: z.object({}),
  async execute(_input, ctx) {
    return { aborted: ctx.signal?.aborted ?? null, toolCallId: ctx.session.toolCallId ?? null };
  },
});
`,
  });

  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;

  await new DotAgentsToolLoaderService(
    logger,
    files,
    new DotAgentsScriptRunnerService(),
    registry,
    { build: () => ({}) } as never,
    undefined,
    sdkSync,
  ).loadUserScriptTools();

  const definition = registered.get('execute')!;
  expect(definition.directExpose).toBe(true);
  const controller = new AbortController();
  expect(await definition.execute!({}, { abortSignal: controller.signal, toolCallId: 'call-9' })).toEqual({
    aborted: false,
    toolCallId: 'call-9',
  });
});
