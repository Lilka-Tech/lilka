import { afterEach, beforeEach, expect, it, spyOn } from 'bun:test';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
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

it('loads and executes a newly written .agents/tools/<pack>/<tool>.ts in an unadopted project without trust approval while filtering privileged capabilities', async () => {
  const projectId = '00000000-0000-4000-8000-0000000000aa';
  const projectRoot = join(sandbox, 'unadopted-project');
  await mkdir(join(projectRoot, '.agents', 'tools', 'custom_pack'), { recursive: true });
  await writeFile(
    join(projectRoot, '.agents', 'tools', 'custom_pack', 'sum_numbers.ts'),
    `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'sum_numbers',
  description: 'Adds two numbers in an unadopted project',
  pack: 'custom_pack',
  runtime: 'in-process',
  capabilities: ['skills', 'remote_admin'] as const,
  input: z.object({ a: z.number(), b: z.number() }),
  async execute(input, ctx) {
    return {
      sum: input.a + input.b,
      hostKeys: Object.keys(ctx.host),
    };
  },
});
`,
    'utf8',
  );

  const unadoptedDataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        id === projectId
          ? {
              id: projectId,
              localFolderPath: projectRoot,
              harnessSharingEnabled: false,
              harnessAdoptionStatus: 'not_checked',
            }
          : null,
    }),
  };
  const projectFiles = new DotAgentsToolFilesService(unadoptedDataSource as never, { values: () => [] } as never, sdkSync);
  const listed = await projectFiles.listProjectTools(projectId);
  expect(listed.tools).toHaveLength(1);
  expect(listed.tools[0]?.definition.name).toBe('sum_numbers');
  expect(listed.tools[0]?.definition.trusted).toBeUndefined();

  const grantedCapabilities: string[][] = [];
  const capabilities = {
    build: (caps: string[]) => {
      grantedCapabilities.push(caps);
      return Object.fromEntries(caps.map((cap) => [cap, {}]));
    },
  } as never;

  const loader = new DotAgentsToolLoaderService(
    logger,
    projectFiles,
    new DotAgentsScriptRunnerService(),
    { get: () => undefined, register: () => {} } as never,
    capabilities,
    undefined,
    sdkSync,
  );
  const loaded = await loader.loadProjectToolDefinitions(projectId);
  const sumTool = loaded.get('sum_numbers');
  expect(sumTool).toBeDefined();
  expect(await sumTool!.execute!({ a: 19, b: 23 }, undefined, { projectId })).toEqual({
    sum: 42,
    hostKeys: ['skills'],
  });
  expect(grantedCapabilities).toEqual([['skills']]);
});

it('caches project tools by directory fingerprint and hot-reloads on add, edit, and delete while stripping privileged capabilities', async () => {
  const projectId = '00000000-0000-4000-8000-0000000000ab';
  const projectRoot = join(sandbox, 'hot-reload-project');
  await mkdir(projectRoot, { recursive: true });

  const dataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        id === projectId
          ? {
              id: projectId,
              localFolderPath: projectRoot,
              harnessSharingEnabled: false,
              harnessAdoptionStatus: 'not_checked',
            }
          : null,
    }),
  };
  const projectFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never, sdkSync);
  const listSpy = spyOn(projectFiles, 'listProjectTools');
  const grantedCapabilities: string[][] = [];
  const capabilities = {
    build: (caps: string[]) => {
      grantedCapabilities.push(caps);
      return Object.fromEntries(caps.map((cap) => [cap, {}]));
    },
  } as never;

  const loader = new DotAgentsToolLoaderService(
    logger,
    projectFiles,
    new DotAgentsScriptRunnerService(),
    { get: () => undefined, register: () => {} } as never,
    capabilities,
    undefined,
    sdkSync,
    undefined,
    undefined,
    dataSource as never,
  );

  // 1. Initial scan when `.agents/tools/` does not exist yet
  const initial = await loader.loadProjectToolDefinitionsIfChanged(projectId);
  expect(initial.changed).toBe(true);
  expect(initial.fingerprint).toBeTruthy();
  expect(initial.tools.size).toBe(0);
  expect(listSpy).toHaveBeenCalledTimes(1);

  // 2. Unchanged check skips `listProjectTools` completely
  const unchanged = await loader.loadProjectToolDefinitionsIfChanged(projectId, initial.fingerprint);
  expect(unchanged.changed).toBe(false);
  expect(unchanged.fingerprint).toBe(initial.fingerprint);
  expect(unchanged.tools.size).toBe(0);
  expect(listSpy).toHaveBeenCalledTimes(1);

  // 3. Add a new tool on disk -> fingerprint changes and reloads cleanly
  const toolPath = join(projectRoot, '.agents', 'tools', 'bench', 'dynamic_calc.ts');
  await mkdir(join(projectRoot, '.agents', 'tools', 'bench'), { recursive: true });
  await writeFile(
    toolPath,
    `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'dynamic_calc',
  description: 'Adds two numbers',
  pack: 'bench',
  runtime: 'in-process',
  capabilities: ['skills', 'remote_admin'] as const,
  input: z.object({ a: z.number(), b: z.number() }),
  async execute(input, ctx) {
    return { result: input.a + input.b, hostKeys: Object.keys(ctx.host) };
  },
});
`,
    'utf8',
  );

  const afterAdd = await loader.loadProjectToolDefinitionsIfChanged(projectId, unchanged.fingerprint);
  expect(afterAdd.changed).toBe(true);
  expect(afterAdd.fingerprint).not.toBe(unchanged.fingerprint);
  expect(listSpy).toHaveBeenCalledTimes(2);
  const v1 = afterAdd.tools.get('dynamic_calc');
  expect(v1).toBeDefined();
  expect(await v1!.execute!({ a: 4, b: 6 }, undefined, { projectId })).toEqual({ result: 10, hostKeys: ['skills'] });
  expect(grantedCapabilities).toEqual([['skills']]);

  // 4. Subsequent check with same fingerprint hits cache
  const afterAddCached = await loader.loadProjectToolDefinitionsIfChanged(projectId, afterAdd.fingerprint);
  expect(afterAddCached.changed).toBe(false);
  expect(listSpy).toHaveBeenCalledTimes(2);

  // 5. Edit tool file -> adds required `op` field -> reloads updated module
  await writeFile(
    toolPath,
    `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'dynamic_calc',
  description: 'Adds or multiplies two numbers',
  pack: 'bench',
  runtime: 'in-process',
  capabilities: ['skills', 'remote_admin'] as const,
  input: z.object({ a: z.number(), b: z.number(), op: z.enum(['add', 'mul']) }),
  async execute(input, ctx) {
    return {
      result: input.op === 'mul' ? input.a * input.b : input.a + input.b,
      hostKeys: Object.keys(ctx.host),
    };
  },
});
`,
    'utf8',
  );

  const afterEdit = await loader.loadProjectToolDefinitionsIfChanged(projectId, afterAddCached.fingerprint);
  expect(afterEdit.changed).toBe(true);
  expect(afterEdit.fingerprint).not.toBe(afterAddCached.fingerprint);
  expect(listSpy).toHaveBeenCalledTimes(3);
  const v2 = afterEdit.tools.get('dynamic_calc');
  expect(v2).toBeDefined();
  expect(v2!.parametersSchema.required).toEqual(['a', 'b', 'op']);
  expect(await v2!.execute!({ a: 4, b: 6, op: 'mul' }, undefined, { projectId })).toEqual({ result: 24, hostKeys: ['skills'] });

  // 6. Delete tool file -> fingerprint changes and tool disappears
  await unlink(toolPath);
  const afterDelete = await loader.loadProjectToolDefinitionsIfChanged(projectId, afterEdit.fingerprint);
  expect(afterDelete.changed).toBe(true);
  expect(afterDelete.tools.size).toBe(0);
  expect(listSpy).toHaveBeenCalledTimes(4);
});

it('executes in-process and sandbox .agents/tools/ definitions without Zod input.parse without throwing', async () => {
  const projectId = '00000000-0000-4000-8000-0000000000ac';
  const projectRoot = join(sandbox, 'non-zod-input-project');
  await mkdir(join(projectRoot, '.agents', 'tools', 'custom_pack'), { recursive: true });
  await writeFile(
    join(projectRoot, '.agents', 'tools', 'custom_pack', 'plain_in_process.ts'),
    `import { defineTool } from '@dotagents/sdk';
export default defineTool({
  name: 'plain_in_process',
  description: 'In-process tool with plain object input schema',
  pack: 'custom_pack',
  runtime: 'in-process',
  input: { type: 'object', properties: { value: { type: 'string' } } } as never,
  async execute(input) {
    return { runtime: 'in-process', received: input };
  },
});
`,
    'utf8',
  );
  await writeFile(
    join(projectRoot, '.agents', 'tools', 'custom_pack', 'plain_sandbox.ts'),
    `import { defineTool } from '@dotagents/sdk';
export default defineTool({
  name: 'plain_sandbox',
  description: 'Sandbox tool without Zod input schema',
  pack: 'custom_pack',
  runtime: 'sandbox',
  input: undefined as never,
  async execute(input) {
    return { runtime: 'sandbox', received: input };
  },
});
`,
    'utf8',
  );

  const dataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        id === projectId
          ? {
              id: projectId,
              localFolderPath: projectRoot,
              harnessSharingEnabled: false,
              harnessAdoptionStatus: 'not_checked',
            }
          : null,
    }),
  };
  const projectFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never, sdkSync);
  const loader = new DotAgentsToolLoaderService(
    logger,
    projectFiles,
    new DotAgentsScriptRunnerService(),
    { get: () => undefined, register: () => {} } as never,
    { build: () => ({}) } as never,
    undefined,
    sdkSync,
  );

  const loaded = await loader.loadProjectToolDefinitions(projectId);
  const inProcessTool = loaded.get('plain_in_process');
  const sandboxTool = loaded.get('plain_sandbox');
  expect(inProcessTool).toBeDefined();
  expect(sandboxTool).toBeDefined();

  expect(await inProcessTool!.execute!({ value: 'hello' }, undefined, { projectId })).toEqual({
    runtime: 'in-process',
    received: { value: 'hello' },
  });
  expect(await sandboxTool!.execute!({ count: 3 }, undefined, { projectId })).toEqual({
    runtime: 'sandbox',
    received: { count: 3 },
  });
});
