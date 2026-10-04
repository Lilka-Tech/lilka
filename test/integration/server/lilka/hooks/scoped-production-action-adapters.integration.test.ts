import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { decodeCompressionHookResult } from '@/server/lilka/messages/domain/services/compression-hook-selection';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { selectConversationSessionContext } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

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
        {
          getRepository: () => ({
            findOneBy: async () => ({ id: skillId, name: 'registered-skill' }),
          }),
        } as never,
        {
          getSkillScripts: async () => [{ name: 'main', entrypoint: 'run.sh', arguments: [] }],
        } as never,
        { syncToFilesystem: async () => undefined } as never,
      );
      const before = (await stat(scriptPath)).mode & 0o777;
      const resolved = await catalog.resolve(`${skillId}:main`);
      expect(resolved).toEqual({
        argv: ['/bin/sh', await realpath(scriptPath)],
        arguments: [],
        readRoot: skillDir,
      });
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
        expression: 'always' as const,
        failurePolicy: { kind: 'stop' as const },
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

  it('stops a saved Agent Action when an Engine disappears before child execution', async () => {
    const target = randomUUID();
    const removedEngine = randomUUID();
    const retainedEngine = randomUUID();
    const calls: unknown[] = [];
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === AgentEntity)
            return {
              findOneBy: async () => ({
                id: target,
                scopeProjectId: project,
                executionSequence: [
                  { type: 'model', id: removedEngine },
                  { type: 'model', id: retainedEngine },
                ],
              }),
            };
          if (entity === ModelEntity) return { exist: async ({ where }: { where: { id: string } }) => where.id === retainedEngine };
          throw new Error('Unexpected repository');
        },
      },
      moduleRef: { get: () => ({ execute: (input: unknown) => calls.push(input) }) },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    await expect(
      executor.execute(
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
            inputTemplate: 'do',
            timeoutMs: 1000,
          },
        },
        boundary,
        scope,
        {},
      ),
    ).rejects.toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
    expect(calls).toEqual([]);
  });

  it('injects child Agent output into the context sent to the parent model', async () => {
    const target = randomUUID();
    const content = new HookContentStore();
    const action = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
      dataSource: {
        getRepository: () => ({
          findOneBy: async () => ({ id: target, scopeProjectId: project }),
        }),
      },
      moduleRef: {
        get: () => ({
          execute: () =>
            (async function* () {
              yield {
                type: 'text-delta',
                text: 'Relevant fact from selected Engine',
              };
            })(),
        }),
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const config = {
      id,
      kind: 'agent' as const,
      enabled: true,
      order: 0,
      condition: null,
      agent: { type: 'agent' as const, id: target },
      inputTemplate: 'Create context',
      timeoutMs: 1000,
    };
    const sink = {
      execute: async (event: typeof boundary & { operationKind?: string }, state: Record<string, unknown>) => {
        if (event.phase !== 'before') return state;
        const result = await action.execute(
          {
            id,
            applicable: true,
            expression: 'always',
            failurePolicy: { kind: 'stop' },
            config,
          },
          event,
          scope,
          state,
        );
        const reference = (result.effects?.[0] as { contentRef: string }).contentRef;
        return {
          context: {
            ...(state.context as object),
            orderedRefs: [{ section: 'memory', contentRef: reference }],
          },
        };
      },
    };
    const plan = await new ScopedConversationContextPlanExecutor(sink as never, content).execute({
      conversationId: randomUUID(),
      projectId: project,
      agentId: agent,
      prompt: 'Question',
      generationRunId: 'parent-run',
    });
    expect(plan.turnContext).toBe('Relevant fact from selected Engine');
  });

  it('passes the source history to a configured Agent compressor and accepts its summary', async () => {
    const target = randomUUID();
    const content = new HookContentStore();
    let childPrompt = '';
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
      dataSource: { getRepository: () => ({ findOneBy: async () => ({ id: target, scopeProjectId: project }) }) },
      moduleRef: {
        get: () => ({
          execute: (input: { userPrompt: string }) => {
            childPrompt = input.userPrompt;
            return (async function* () {
              yield { type: 'text-delta', text: 'Keep the decision.' };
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
          inputTemplate: 'Summarize decisions',
          timeoutMs: 1000,
        },
      },
      { ...boundary, boundary: 'context', operationKind: 'compression' },
      scope,
      { context: { sourceText: 'User chose option A.' } },
    );
    expect(childPrompt).toContain('User chose option A.');
    const reference = (result.effects?.[0] as { contentRef: string }).contentRef;
    expect(decodeCompressionHookResult(content.take(reference))).toBe('Keep the decision.');
  });

  it('executes only the registered script through the bounded process adapter', async () => {
    const scriptPath = join(directory, 'registered.sh');
    const markerPath = join(directory, 'executed.txt');
    await writeFile(scriptPath, '#!/bin/sh\nprintf executed > "$1"\nread input\nprintf "Context from script: %s" "$input"\n');
    await chmod(scriptPath, 0o700);
    const reference = `${randomUUID()}:main`;
    let allowedReads: string[] = [];
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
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
    const action = {
      id,
      applicable: true,
      expression: 'always',
      failurePolicy: { kind: 'stop' },
      config: {
        id,
        kind: 'script' as const,
        enabled: true,
        order: 0,
        condition: null,
        script: { type: 'script' as const, id: reference },
        args: [markerPath],
        timeoutMs: 1000,
        outputLimit: 1024,
      },
    };
    await executor.execute(action, boundary, scope, {});
    expect(await readFile(markerPath, 'utf8')).toBe('executed');
    expect(allowedReads).toEqual([directory]);
    const result = await executor.execute(action, { ...boundary, boundary: 'context', operationKind: 'assembly' }, scope, { context: { query: 'Question' } });
    const outputReference = (result.effects?.[0] as { contentRef: string }).contentRef;
    const plan = await new ScopedConversationContextPlanExecutor(
      {
        execute: async (event: { phase: string }, state: Record<string, unknown>) =>
          event.phase === 'before' ? { context: { ...(state.context as object), orderedRefs: [{ section: 'memory', contentRef: outputReference }] } } : state,
      } as never,
      content,
    ).execute({ conversationId: randomUUID(), projectId: project, agentId: agent, prompt: 'Question' });
    expect(plan.turnContext).toBe('Context from script: Question');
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
