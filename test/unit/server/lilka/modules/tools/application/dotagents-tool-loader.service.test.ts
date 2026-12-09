import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

const logger = { info() {}, warn() {} } as never;

const scriptTool = (overrides: Record<string, unknown> = {}) => ({
  slug: 'run_js',
  packSlug: 'code_mode',
  scope: 'user',
  projectId: null,
  scopeRoot: '/tmp/.agents',
  relativePath: '.agents/tools/code_mode/run_js.yaml',
  absolutePath: '/tmp/.agents/tools/code_mode/run_js.yaml',
  overridesGlobal: false,
  overriddenByProject: false,
  yaml: '',
  definition: {
    kind: 'script',
    name: 'run_js',
    description: 'Run JavaScript',
    pack: 'code_mode',
    executor: { type: 'script', entrypoint: 'run_js.ts' },
    parameters: { type: 'object', properties: { value: { type: 'number' } } },
    ...overrides,
  },
  sourceFiles: { 'run_js.ts': 'export default async (input: { value: number }) => ({ doubled: Number(input.value) * 2 });' },
});

it('registers DotAgents script tools and executes their TypeScript', async () => {
  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;
  const files = { list: async () => ({ tools: [scriptTool()], packs: [] }), projectWorkspaceRoot: async () => process.cwd() } as never;

  const loaded = await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, {
    build: () => ({}),
  } as never).loadUserScriptTools();

  expect(loaded.loaded).toEqual(['run_js']);
  const definition = registered.get('run_js')!;
  expect(definition.dotAgentsManaged).toBe(true);
  expect(definition.group).toBe('code_mode');
  expect(await definition.execute!({ value: 21 })).toEqual({ doubled: 42 });
});

it('keeps a native tool with the same name and skips YAML without an entrypoint source', async () => {
  const registered = new Map<string, ToolDefinition>([['run_js', { name: 'run_js', description: 'native', group: 'code_mode', parametersSchema: {} }]]);
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;
  const files = {
    list: async () => ({
      tools: [scriptTool(), scriptTool({ name: 'render_html', executor: { type: 'script', entrypoint: 'render_html.ts' } })],
      packs: [],
    }),
    projectWorkspaceRoot: async () => null,
  } as never;

  const loaded = await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, {
    build: () => ({}),
  } as never).loadUserScriptTools();

  expect(loaded.loaded).toEqual([]);
  expect(loaded.skipped).toEqual(['run_js', 'render_html']);
  expect(registered.get('run_js')?.description).toBe('native');
});

it('registers bridge tools in-process with only their declared capabilities', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-bridge-'));
  try {
    await mkdir(join(directory, 'tools', 'skills'), { recursive: true });
    const source = `type Context = { projectId: string | null; lilka: { skills: { search: (input: unknown) => Promise<unknown> } } };
export default async function execute(input: { query: string }, context: Context) {
  return { query: input.query, projectId: context.projectId, found: await context.lilka.skills.search(input) };
}`;
    await writeFile(join(directory, 'tools', 'skills', 'search_skills.ts'), source);
    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
    } as never;
    const files = {
      list: async () => ({
        tools: [
          {
            ...scriptTool(),
            slug: 'search_skills',
            packSlug: 'skills',
            scopeRoot: directory,
            definition: {
              kind: 'script',
              name: 'search_skills',
              description: 'Search skills',
              pack: 'skills',
              executor: { type: 'bridge', entrypoint: 'search_skills.ts', capabilities: ['skills'] },
              parameters: { type: 'object', properties: { query: { type: 'string' } } },
            },
            sourceFiles: { 'search_skills.ts': source },
          },
        ],
        packs: [],
      }),
      projectWorkspaceRoot: async () => '/project',
    } as never;
    const capabilities = {
      build: (granted: string[]) => ({ skills: { search: async (input: unknown) => ({ echoed: input, granted }) } }),
    } as never;

    const loaded = await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, capabilities).loadUserScriptTools();

    expect(loaded.loaded).toEqual(['search_skills']);
    expect(await registered.get('search_skills')!.execute!({ query: 'sql' }, undefined, { projectId: 'project-a' })).toEqual({
      query: 'sql',
      projectId: 'project-a',
      found: { echoed: { query: 'sql' }, granted: ['skills'] },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('marks executor.direct bridge tools as directly exposed and forwards call options', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-direct-'));
  try {
    await mkdir(join(directory, 'tools', 'code_mode'), { recursive: true });
    const source = `type Context = { abortSignal?: AbortSignal; toolCallId?: string };
export default async function execute(_input: unknown, context: Context) {
  return { aborted: context.abortSignal?.aborted ?? null, toolCallId: context.toolCallId ?? null };
}`;
    await writeFile(join(directory, 'tools', 'code_mode', 'execute.ts'), source);
    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
    } as never;
    const files = {
      list: async () => ({
        tools: [
          {
            ...scriptTool(),
            slug: 'execute',
            scopeRoot: directory,
            definition: {
              kind: 'script',
              name: 'execute',
              description: 'Run code',
              pack: 'code_mode',
              executor: { type: 'bridge', entrypoint: 'execute.ts', capabilities: [], direct: true },
              parameters: { type: 'object', properties: {} },
            },
            sourceFiles: { 'execute.ts': source },
          },
        ],
        packs: [],
      }),
      projectWorkspaceRoot: async () => null,
    } as never;

    await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, { build: () => ({}) } as never).loadUserScriptTools();

    const definition = registered.get('execute')!;
    expect(definition.directExpose).toBe(true);
    const controller = new AbortController();
    expect(await definition.execute!({}, { abortSignal: controller.signal, toolCallId: 'call-9' })).toEqual({ aborted: false, toolCallId: 'call-9' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
