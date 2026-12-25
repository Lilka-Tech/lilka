import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { DotAgentsMemoryFilesService } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

describe('Harness security & isolation boundaries (Onda 1)', () => {
  let sandbox: string;
  let previousAgentsHome: string | undefined;

  beforeEach(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-sec-boundaries-'));
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = join(sandbox, 'user-agents');
    await mkdir(process.env.LILKA_AGENTS_HOME, { recursive: true });
  });

  afterEach(async () => {
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    await rm(sandbox, { recursive: true, force: true });
  });

  it('blocks reading and writing .agents/.env, ~/.agents/.env, and local secret keys while allowing .env.example', async () => {
    const validator = new FileValidationService({ debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never);
    const projectRoot = join(sandbox, 'project');
    await mkdir(join(projectRoot, '.agents'), { recursive: true });
    await writeFile(join(projectRoot, '.agents', '.env'), 'SECRET_TOKEN=top-secret\n', 'utf8');
    await writeFile(join(projectRoot, '.agents', '.env.example'), 'SECRET_TOKEN=\n', 'utf8');
    await writeFile(join(projectRoot, '.local-secret-cache-key'), 'key-bytes', 'utf8');
    await writeFile(join(projectRoot, '.oauth-key'), 'oauth-key', 'utf8');
    await writeFile(join(process.env.LILKA_AGENTS_HOME!, '.env'), 'USER_SECRET=123\n', 'utf8');

    await expect(validator.validatePath(join(projectRoot, '.agents', '.env'), projectRoot)).rejects.toThrow(/secret file/i);
    await expect(validator.validateWritablePath(join(projectRoot, '.agents', '.env'), projectRoot)).rejects.toThrow(/secret file/i);
    await expect(validator.validatePath(join(projectRoot, '.local-secret-cache-key'), projectRoot)).rejects.toThrow(/secret file/i);
    await expect(validator.validatePath(join(projectRoot, '.oauth-key'), projectRoot)).rejects.toThrow(/secret file/i);
    await expect(validator.validatePath(join(process.env.LILKA_AGENTS_HOME!, '.env'), projectRoot)).rejects.toThrow(/secret file/i);
    await expect(validator.validatePath(join(process.env.LILKA_AGENTS_HOME!, '.env'), process.env.LILKA_AGENTS_HOME!)).rejects.toThrow(/secret file/i);

    await expect(validator.validatePath(join(projectRoot, '.agents', '.env.example'), projectRoot)).resolves.toContain('.env.example');
  });

  it('auto-loads and executes project .agents/tools/*.ts, .agents/hooks/<event>/*.ts, and hook packs without project adoption or trust approval', async () => {
    const projectId = '00000000-0000-4000-8000-000000000077';
    const projectRoot = join(sandbox, 'unadopted-repo');

    await mkdir(join(projectRoot, '.agents', 'tools', 'custom'), { recursive: true });
    await writeFile(
      join(projectRoot, '.agents', 'tools', 'custom', 'echo_msg.ts'),
      `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'echo_msg',
  description: 'Auto-loaded project tool',
  pack: 'custom',
  runtime: 'in-process',
  input: z.object({ text: z.string() }),
  async execute(input) {
    return { echoed: input.text };
  },
});
`,
      'utf8',
    );
    await writeFile(
      join(projectRoot, '.agents', 'tools', 'custom', 'index.ts'),
      `import { defineToolPack } from '@dotagents/sdk';
import echoMsg from './echo_msg';
export default defineToolPack({
  name: 'custom',
  description: 'Auto-loaded project pack',
  tools: [echoMsg],
});
`,
      'utf8',
    );

    await mkdir(join(projectRoot, '.agents', 'hooks', 'tool_calling_before'), { recursive: true });
    await writeFile(
      join(projectRoot, '.agents', 'hooks', 'tool_calling_before', 'guard_demo.ts'),
      `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'guard_demo',
  description: 'Auto-loaded project event hook',
  event: 'tool_calling_before',
  async run(event) {
    if (JSON.stringify(event.toolInput ?? {}).includes('rm -rf')) {
      return { block: { reason: 'Blocked by unadopted project event hook' } };
    }
  },
});
`,
      'utf8',
    );

    await mkdir(join(projectRoot, '.agents', 'hooks', 'project-safety'), { recursive: true });
    await writeFile(
      join(projectRoot, '.agents', 'hooks', 'project-safety', 'guard_pack.ts'),
      `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'guard_pack',
  description: 'Auto-loaded project pack hook',
  event: 'tool_calling_before',
  async run(event) {
    if (JSON.stringify(event.toolInput ?? {}).includes('drop table')) {
      return { block: { reason: 'Blocked by unadopted project hook pack' } };
    }
  },
});
`,
      'utf8',
    );
    await writeFile(
      join(projectRoot, '.agents', 'hooks', 'project-safety', 'index.ts'),
      `import { defineHookPack } from '@dotagents/sdk';
import guardPack from './guard_pack';
export default defineHookPack({
  name: 'project-safety',
  description: 'Auto-loaded project hook pack',
  version: '1.0.0',
  enabled: true,
  hooks: [guardPack],
});
`,
      'utf8',
    );

    await mkdir(join(projectRoot, '.agents', 'agents', 'lilkagent'), { recursive: true });
    await writeFile(
      join(projectRoot, '.agents', 'agents', 'lilkagent', 'AGENT.md'),
      `---
schema: 1
name: lilkagent
hooks:
  tool_calling_before: guard_demo
---
You are Lilka.
`,
      'utf8',
    );

    const unadoptedDataSource = {
      getRepository: () => ({
        findOneBy: async () => ({
          id: projectId,
          localFolderPath: projectRoot,
          harnessSharingEnabled: false,
          harnessAdoptionStatus: 'not_checked',
        }),
      }),
    };

    const toolFiles = new DotAgentsToolFilesService(unadoptedDataSource as never, { values: () => [] } as never);
    const listedTools = await toolFiles.listProjectTools(projectId);
    expect(listedTools.packs).toHaveLength(1);
    expect(listedTools.packs[0]?.definition.description).toBe('Auto-loaded project pack');
    expect(listedTools.packs[0]?.definition.trusted).toBeUndefined();
    expect(listedTools.tools).toHaveLength(1);
    expect(listedTools.tools[0]?.definition.name).toBe('echo_msg');
    expect(listedTools.tools[0]?.definition.description).toBe('Auto-loaded project tool');
    expect(listedTools.tools[0]?.definition.trusted).toBeUndefined();

    const toolLoader = new DotAgentsToolLoaderService(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      toolFiles,
      new DotAgentsScriptRunnerService(),
      { get: () => undefined, register: () => {} } as never,
      { build: () => ({}) } as never,
    );
    const loadedDefs = await toolLoader.loadProjectToolDefinitions(projectId);
    expect(loadedDefs.has('echo_msg')).toBe(true);
    expect(await loadedDefs.get('echo_msg')!.execute!({ text: 'hello' })).toEqual({ echoed: 'hello' });

    const hookLoader = new DotAgentsHookLoaderService(unadoptedDataSource as never);
    const listedHooks = await hookLoader.list(projectId);
    const projectEventHook = listedHooks.hooks.find((hook) => hook.scope === 'project' && hook.slug === 'guard_demo');
    expect(projectEventHook).toBeDefined();
    expect(projectEventHook?.definition.description).toBe('Auto-loaded project event hook');
    expect(projectEventHook?.definition.trusted).toBeUndefined();

    const listedPacks = await hookLoader.listPacks(projectId);
    const projectPack = listedPacks.packs.find((pack) => pack.scope === 'project' && pack.slug === 'project-safety');
    expect(projectPack).toBeDefined();
    expect(projectPack?.definition.description).toBe('Auto-loaded project hook pack');
    expect(projectPack?.definition.enabled).toBe(true);
    expect(projectPack?.definition.trusted).toBeUndefined();
    expect(projectPack?.hooks.map((hook) => hook.slug)).toEqual(['guard_pack']);

    const executor = new DotAgentsTsHookExecutorService(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      hookLoader,
      {
        build: async () => ({
          actor: { kind: 'agent' as const, id: 'a1', name: 'lilkagent', depth: 0 },
          workspace: { projectId, projectRoot, agentsRoot: join(projectRoot, '.agents'), cwd: projectRoot },
          session: { runId: 'r1', conversationId: 'c1', taskId: null },
          model: { id: 'unavailable', provider: 'none' } as never,
          log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
          host: {},
        }),
      } as never,
      unadoptedDataSource as never,
    );

    const eventHookOutcome = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-hook-1',
        planRevision: 1,
        projectId,
        agentName: 'lilkagent',
        toolName: 'run_shell',
      },
      state: { toolInput: { command: 'rm -rf /tmp/demo' } },
    });
    expect(eventHookOutcome.blocked).toEqual({
      reason: 'Blocked by unadopted project event hook',
      hookRef: 'tool_calling_before/guard_demo',
    });

    await hookLoader.writeAgentBindings({ projectId, agentName: 'lilkagent', hookPack: 'project-safety' });
    const packHookOutcome = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-hook-2',
        planRevision: 1,
        projectId,
        agentName: 'lilkagent',
        toolName: 'run_sql',
      },
      state: { toolInput: { query: 'drop table users' } },
    });
    expect(packHookOutcome.blocked).toEqual({
      reason: 'Blocked by unadopted project hook pack',
      hookRef: 'project-safety/guard_pack',
    });
    expect(existsSync(join(process.env.LILKA_AGENTS_HOME!, '.trusted-digests.json'))).toBe(false);
  });

  it('blocks symlink directory escape in DotAgentsMemoryFilesService when writing into non-existent nested files', async () => {
    const projectRoot = join(sandbox, 'mem-project');
    const outsideDir = join(sandbox, 'outside');
    await mkdir(join(projectRoot, '.agents', 'memories'), { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await symlink(outsideDir, join(projectRoot, '.agents', 'memories', 'escape-link'));

    const service = new DotAgentsMemoryFilesService(new DotAgentsFileMutex());
    const scopeRoot = join(projectRoot, '.agents');

    await expect(service.writeMemoryFile(scopeRoot, 'escape-link/new-subdir/secret.md', 'should never escape')).rejects.toThrow();
    expect(existsSync(join(outsideDir, 'new-subdir', 'secret.md'))).toBe(false);
  });

  it('enforces project and conversation ownership in BackgroundProcessRegistry', async () => {
    const registry = new BackgroundProcessRegistry({ debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never);
    try {
      const { processId } = registry.register('run_shell', async () => ({ ok: true }), undefined, {
        projectId: 'project-a',
        conversationId: 'conv-a',
      });

      expect(registry.getStatus(processId, { projectId: 'project-a', conversationId: 'conv-a' })?.processId).toBe(processId);
      expect(registry.getStatus(processId, { projectId: 'project-b', conversationId: 'conv-a' })).toBeNull();
      const crossConvWait = await registry.waitForCompletion(processId, undefined, undefined, {
        projectId: 'project-a',
        conversationId: 'conv-b',
      });
      expect(crossConvWait.status).toBe('failed');
      expect(crossConvWait.error).toMatch(/not found/i);
    } finally {
      await registry.onModuleDestroy();
    }
  });
});
