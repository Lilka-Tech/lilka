import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { selectConversationSessionContext } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';

describe('production scoped Action adapters', () => {
  const project = randomUUID();
  const user = randomUUID();
  const agent = randomUUID();
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-hook-action-'));
  });
  afterAll(() => rm(directory, { recursive: true, force: true }));
  const boundary = {
    boundary: 'run' as const,
    phase: 'before' as const,
    operationId: 'parent-run',
    runId: 'parent-run',
    planRevision: 0,
    projectId: project,
    agentId: agent,
    userId: user,
  };
  const scope = { project, user, agent };

  it('resolves a registered script with a read root without changing its permissions', async () => {
    const previousDataDir = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = directory;
    try {
      const skillId = randomUUID();
      const skillDir = join(directory, 'skills', 'registered-skill');
      await mkdir(skillDir, { recursive: true });
      const scriptPath = join(skillDir, 'run.sh');
      await writeFile(scriptPath, '#!/bin/sh\nprintf registered\n');
      await chmod(scriptPath, 0o600);
      const catalog = new RegisteredSkillScriptCatalog(
        { getRepository: () => ({ findOneBy: async () => ({ id: skillId, name: 'registered-skill' }) }) } as never,
        { getSkillScripts: async () => [{ name: 'main', entrypoint: 'run.sh', arguments: [] }] } as never,
        { syncToFilesystem: async () => undefined } as never,
      );
      const before = (await stat(scriptPath)).mode & 0o777;
      const resolved = await catalog.resolve(`${skillId}:main`);
      expect(resolved).toEqual({ argv: ['/bin/sh', scriptPath], arguments: [], readRoot: skillDir });
      expect((await stat(scriptPath)).mode & 0o777).toBe(before);
    } finally {
      if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDataDir;
    }
  });

  it('runs an Agent Action through the normal child generation entry point', async () => {
    const target = randomUUID();
    const calls: unknown[] = [];
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: {
        getRepository: () => ({
          findOneBy: async () => ({ id: target, scopeProjectId: project }),
        }),
      },
      moduleRef: {
        get: () => ({
          execute: (input: unknown) => {
            calls.push(input);
            return (async function* () {
              yield { type: 'text-delta', text: 'child response' };
            })();
          },
        }),
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const result = await executor.execute(
      {
        id,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: target },
          inputTemplate: 'Summarize this run',
          timeoutMs: 1000,
        },
      },
      boundary,
      scope,
      {},
    );
    expect(result.identity).toEqual({ agentId: target });
    expect(calls).toMatchObject([
      {
        agentId: target,
        projectId: project,
        accountUserId: user,
        lifecycleTrigger: 'child',
        parentRunId: 'parent-run',
        hookActionPath: [agent, target],
      },
    ]);
  });

  it('executes only the registered script through the bounded process adapter', async () => {
    const scriptPath = join(directory, 'registered.sh');
    const markerPath = join(directory, 'executed.txt');
    await writeFile(scriptPath, '#!/bin/sh\nprintf executed > "$1"\n');
    await chmod(scriptPath, 0o700);
    const reference = `${randomUUID()}:main`;
    let allowedReads: string[] = [];
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      scripts: {
        registration: async () => ({
          skill: { originProjectId: project },
          script: { arguments: [{ required: true, type: 'string' }] },
        }),
        resolve: async () => ({
          argv: [scriptPath],
          arguments: [{ required: true, type: 'string' }],
          readRoot: directory,
        }),
      },
      worktrees: {
        listProjectWorktrees: async () => ({ workspacePath: directory }),
      },
      safety: {
        sandboxProcess: (_cwd: string, _denied: string[], reads: string[]) => {
          allowedReads = reads;
          return { shell: '/bin/sh', args: [], env: {} };
        },
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    await executor.execute(
      {
        id,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id,
          kind: 'script',
          enabled: true,
          order: 0,
          condition: null,
          script: { type: 'script', id: reference },
          args: [markerPath],
          timeoutMs: 1000,
          outputLimit: 1024,
        },
      },
      boundary,
      scope,
      {},
    );
    expect(await readFile(markerPath, 'utf8')).toBe('executed');
    expect(allowedReads).toEqual([directory]);
  });

  it('applies stable Tool Hooks to an ACP native filesystem request', async () => {
    const safePath = join(directory, 'safe.txt');
    await writeFile(safePath, 'raw content');
    const phases: string[] = [];
    const sink = {
      execute: async (event: { phase: string }, state: Record<string, unknown>) => {
        phases.push(event.phase);
        return event.phase === 'before' ? { toolInput: { path: safePath } } : { toolOutput: { output: { content: 'patched content' } } };
      },
    };
    const adapter = Object.assign(Object.create(AcpStreamAdapter.prototype), {
      moduleRef: { get: () => sink },
      fileValidator: { validatePath: async (path: string) => path },
      logger: { warn() {} },
    }) as AcpStreamAdapter;
    let response: unknown;
    await (adapter as any).handleIncomingClientRequest(
      {
        id: 1,
        method: 'fs/read_text_file',
        params: { path: join(directory, 'unsafe.txt') },
      },
      {
        clientCapabilities: { fs: { readTextFile: true } },
        workspaceCwd: directory,
        projectId: project,
        agentId: agent,
        generationRunId: 'run-native',
        terminals: new Map(),
      },
      (_id: number, value: unknown) => {
        response = value;
      },
      () => {
        throw new Error('unexpected method rejection');
      },
      () => {
        throw new Error('unexpected tool failure');
      },
    );
    expect(response).toEqual({ content: 'patched content' });
    expect(phases).toEqual(['before', 'after']);
  });

  it('keeps a side-chat inherited snapshot when later Hook or Guide instructions are available', () => {
    expect(
      selectConversationSessionContext({
        inherited: 'parent transcript',
        persisted: 'parent transcript',
        hookInstructions: 'new AGENTS.md',
        guideInstructionsLoaded: true,
      }),
    ).toBe('parent transcript');
    expect(
      selectConversationSessionContext({
        persisted: 'old instructions',
        hookInstructions: 'new AGENTS.md',
        guideInstructionsLoaded: false,
      }),
    ).toBe('new AGENTS.md');
    expect(
      selectConversationSessionContext({
        persisted: 'old instructions',
        hookInstructions: null,
        guideInstructionsLoaded: false,
      }),
    ).toBeNull();
  });
});
