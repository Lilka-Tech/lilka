import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

const tempDirs: string[] = [];
const originalHome = process.env.LILKA_AGENTS_HOME;

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = originalHome;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function makeContext(overrides?: Partial<DotAgentsContext<Record<string, unknown>>>): DotAgentsContext<Record<string, unknown>> {
  return {
    model: {
      id: 'anthropic/claude-sonnet-4-5',
      provider: 'anthropic',
      generateText: async ({ prompt }) => ({ text: `main:${prompt ?? ''}` }),
      generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
    },
    supportModel: {
      id: 'anthropic/claude-haiku-4-5',
      provider: 'anthropic',
      generateText: async ({ prompt }) => ({ text: `fast:${prompt ?? ''}` }),
      generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
    },
    decisions: {
      predicate: async ({ prompt }) => ({ value: prompt.includes('allow'), probability: 0.9, confidence: 0.85 }),
      choice: async ({ options }) => ({ selectedId: options[0]?.id ?? null, abstained: false }),
      score: async () => ({ expected: 2, probabilities: { '2': 1 } }),
    },
    actor: { kind: 'agent', id: 'agent-1', name: 'lilkagent', depth: 0 },
    workspace: {
      projectId: 'proj-1',
      projectRoot: '/tmp/proj',
      agentsRoot: '/tmp/proj/.agents',
      globalAgentsRoot: '/tmp/.agents',
      cwd: '/tmp/proj',
    },
    session: { runId: 'run-1', conversationId: 'conv-1', taskId: null, principal: 'u1' },
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    host: {},
    ...overrides,
  };
}

describe('DotAgents TS-first tools, project re-export linking, and sandbox RPC', () => {
  it('saves global TS tools, ignores legacy YAML, links to project via @agents/tools/*, and supports .extend()', async () => {
    const userRoot = await createTempDir('dotagents-global-');
    const projectWorkspace = await createTempDir('dotagents-proj-ws-');
    process.env.LILKA_AGENTS_HOME = userRoot;

    const fakeDataSource = {
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => (id === 'proj-1' ? { id: 'proj-1', localFolderPath: projectWorkspace } : null),
      }),
    };
    const fakeRegistry = { values: () => [] as ToolDefinition[] };
    const sdkSync = new DotAgentsSdkSyncService();
    const filesService = new DotAgentsToolFilesService(fakeDataSource as never, fakeRegistry as never, sdkSync);

    // Legacy YAML and loose root tools/*.ts files must be completely ignored
    await mkdir(join(userRoot, 'tools', 'legacy'), { recursive: true });
    await writeFile(join(userRoot, 'tools', 'legacy', 'old_tool.yaml'), 'schema: 1\nname: old_tool\ndescription: legacy\n', 'utf8');
    await writeFile(
      join(userRoot, 'tools', 'loose_root.ts'),
      `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({ name: 'loose_root', description: 'loose', input: z.object({}), async execute() { return {}; } });
`,
      'utf8',
    );

    await expect(
      filesService.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: '',
        slug: 'no_group',
        source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({ name: 'no_group', description: 'no group', input: z.object({}), async execute() { return {}; } });
`,
      }),
    ).rejects.toThrow('TOOL_GROUP_REQUIRED');

    const saved = await filesService.saveToolSource({
      scope: 'user',
      projectId: null,
      packSlug: 'demo',
      slug: 'summarize',
      source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'summarize',
  description: 'Summarizes input using supportModel or model.',
  pack: 'demo',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({ text: z.string() }),
  async execute(input, ctx) {
    const fast = ctx.supportModel ? (await ctx.supportModel.generateText({ prompt: input.text })).text : null;
    const main = (await ctx.model.generateText({ prompt: input.text })).text;
    return { actor: ctx.actor.kind, fast, main };
  },
});
`,
    });
    expect(saved.slug).toBe('summarize');
    expect(saved.linkKind).toBe('local');

    const globalCatalog = await filesService.listGlobalCatalog();
    expect(globalCatalog.tools.map((t) => t.slug)).toEqual(['summarize']);

    // Clone global tool into project as a literal standalone copy in ./.agents/tools/
    const linked = await filesService.linkGlobalTool({
      projectId: 'proj-1',
      globalPackSlug: 'demo',
      globalToolSlug: 'summarize',
    });
    expect(linked.scope).toBe('project');
    expect(linked.linkKind).toBe('local');
    expect(linked.source).toContain('defineTool');
    expect(linked.source).not.toContain("export { default } from '@agents/tools/demo/summarize'");

    // Load project tool via DotAgentsToolLoaderService and execute as a subagent
    const registered = new Map<string, ToolDefinition>();
    const registryContract = {
      get: (name: string) => registered.get(name),
      register: (name: string, def: ToolDefinition) => registered.set(name, def),
    };
    const logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };
    const runner = new DotAgentsScriptRunnerService();
    const capabilities = { build: () => ({}) };
    const contextFactory = {
      build: async (input: { actor?: Partial<DotAgentsContext['actor']> }) =>
        makeContext({
          actor: {
            kind: input.actor?.kind ?? 'agent',
            id: input.actor?.id ?? 'a1',
            name: input.actor?.name ?? 'agent',
            depth: input.actor?.depth ?? 0,
          },
        }),
    };

    const loader = new DotAgentsToolLoaderService(
      logger as never,
      filesService,
      runner,
      registryContract as never,
      capabilities as never,
      contextFactory as never,
      sdkSync,
    );

    const projectMap = await loader.loadProjectToolDefinitions('proj-1');
    const toolDef = projectMap.get('summarize');
    expect(toolDef).toBeDefined();

    const subagentOutput = await toolDef!.execute!({ text: 'hello' }, undefined, {
      projectId: 'proj-1',
      agentId: 'sub-1',
      agentName: 'worker',
      subagent: { currentDepth: 1, role: 'worker' },
    });
    expect(subagentOutput).toEqual({
      actor: 'subagent',
      fast: 'fast:hello',
      main: 'main:hello',
    });
  });

  it('bridges ctx.model, ctx.supportModel, and ctx.decisions into sandbox subprocess tools via local RPC', async () => {
    const userRoot = await createTempDir('dotagents-sandbox-');
    process.env.LILKA_AGENTS_HOME = userRoot;
    await new DotAgentsSdkSyncService().syncUserSdk(userRoot);

    const toolPath = join(userRoot, 'tools', 'demo', 'sandbox_ai.ts');
    await mkdir(join(userRoot, 'tools', 'demo'), { recursive: true });
    await writeFile(
      toolPath,
      `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'sandbox_ai',
  description: 'Runs in sandbox subprocess and calls model, supportModel, and decisions.',
  runtime: 'sandbox',
  input: z.object({ topic: z.string() }),
  async execute(input, ctx) {
    const main = await ctx.model.generateText({ prompt: input.topic });
    const fast = ctx.supportModel ? await ctx.supportModel.generateText({ prompt: input.topic }) : null;
    const dec = ctx.decisions ? await ctx.decisions.predicate({ prompt: 'allow topic?', state: input.topic }) : null;
    return {
      actorKind: ctx.actor.kind,
      main: main.text,
      fast: fast?.text ?? null,
      allowed: dec?.value ?? null,
    };
  },
});
`,
      'utf8',
    );

    const runner = new DotAgentsScriptRunnerService();
    const output = await runner.execute({
      modulePath: toolPath,
      args: { topic: 'dotagents' },
      dotAgentsContext: makeContext({ actor: { kind: 'subagent', id: 's1', name: 'helper', depth: 1 } }),
    });

    expect(output).toEqual({
      actorKind: 'subagent',
      main: 'main:dotagents',
      fast: 'fast:dotagents',
      allowed: true,
    });
    expect(existsSync(join(userRoot, '.sdk'))).toBe(false);
    expect(existsSync(join(userRoot, 'node_modules'))).toBe(false);
    expect(existsSync(join(userRoot, 'tsconfig.json'))).toBe(false);
  });
});
