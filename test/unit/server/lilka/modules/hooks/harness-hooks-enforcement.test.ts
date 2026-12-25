import { describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { defineHook } from '@/shared/dotagents-sdk';

describe('Harness hooks enforcement (Onda 1)', () => {
  it('blocks execute_tool invocation in native ToolSetBuilderAdapter when tool_calling_before sets toolBlocked', async () => {
    const underlyingExecute = mock(async () => ({ ran: true }));
    const beforeCalls: Array<{ toolName?: unknown; toolInput?: unknown }> = [];
    const fakeSink = {
      execute: mock(async (event: { phase: string; toolName?: string }, state: Record<string, unknown>) => {
        if (event.phase === 'before') {
          beforeCalls.push({ toolName: event.toolName, toolInput: state.toolInput });
          return {
            ...state,
            toolBlocked: { reason: 'Blocked destructive shell command', hookRef: 'default-safety/guard_destructive_shell' },
          };
        }
        return state;
      }),
    };

    const fakeModuleRef = {
      get: (token: unknown) => {
        if (token === ScopedLifecycleSink) return fakeSink;
        return undefined;
      },
    };
    const adapter = new ToolSetBuilderAdapter(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      fakeModuleRef as never,
    );

    const wrapped = (
      adapter as unknown as {
        withNativeLifecycle: (
          tools: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => Record<string, { execute: (args: unknown) => Promise<unknown> }>;
      }
    ).withNativeLifecycle(
      {
        execute_tool: {
          description: 'Discovery executor',
          execute: underlyingExecute,
        },
      },
      { agentId: 'agent-1', projectId: 'project-1', conversationId: 'conv-1', generationRunId: 'run-1' },
    );

    const result = await wrapped.execute_tool.execute({ name: 'run_shell', arguments: { command: 'rm -rf /' } });

    expect(underlyingExecute).not.toHaveBeenCalled();
    expect(beforeCalls[0]).toEqual({
      toolName: 'run_shell',
      toolInput: { command: 'rm -rf /' },
    });
    expect(result).toEqual({
      success: false,
      code: 'HOOK_BLOCKED',
      error: 'Blocked destructive shell command',
      hookRef: 'default-safety/guard_destructive_shell',
    });
  });

  it('recovers from a failing native tool when tool_calling_error returns fallbackOutput', async () => {
    const fakeSink = {
      execute: mock(async (event: { phase: string }, state: Record<string, unknown>) => {
        if (event.phase === 'error') {
          return {
            ...state,
            toolRecovered: true,
            toolOutput: { recovered: true, hint: 'use safe alternative' },
          };
        }
        return state;
      }),
    };

    const fakeModuleRef = {
      get: (token: unknown) => {
        if (token === ScopedLifecycleSink) return fakeSink;
        return undefined;
      },
    };
    const adapter = new ToolSetBuilderAdapter(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      fakeModuleRef as never,
    );

    const wrapped = (
      adapter as unknown as {
        withNativeLifecycle: (
          tools: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => Record<string, { execute: (args: unknown) => Promise<unknown> }>;
      }
    ).withNativeLifecycle(
      {
        file_read: {
          description: 'Read file',
          execute: async () => {
            throw new Error('ENOENT');
          },
        },
      },
      { agentId: 'agent-1', projectId: 'project-1', conversationId: 'conv-1', generationRunId: 'run-1' },
    );

    const result = await wrapped.file_read.execute({ path: 'missing.txt' });
    expect(result).toEqual({ recovered: true, hint: 'use safe alternative' });
  });

  it('enforces hook blocking on ACP live tools and rejects forged nested __active keys', async () => {
    const liveExec = mock(async () => ({ ok: true }));
    const fakeSink = {
      execute: mock(async (event: { phase: string; toolName?: string }, state: Record<string, unknown>) => {
        if (event.phase === 'before' && event.toolName === 'run_shell') {
          return {
            ...state,
            toolBlocked: { reason: 'ACP shell blocked', hookRef: 'guard_destructive_shell' },
          };
        }
        return state;
      }),
    };

    const bridge = new AcpWorkspaceBridge(
      ['execute_tool'],
      { has: () => false, getSchema: () => null, execute: async () => ({}) } as never,
      { get: () => undefined, values: () => [] } as never,
      { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      undefined,
      undefined,
      undefined,
      undefined,
      new Map(),
      'project-1',
      undefined,
      'agent-1',
      'run-1',
      fakeSink as never,
      undefined,
      {
        resolveTools: async () =>
          ({
            execute_tool: {
              description: 'Execute tool',
              execute: liveExec,
            },
          }) as never,
      },
    );

    const config = await bridge.open();
    try {
      const bridgeUrl = config.env.find((entry) => entry.name === 'LILKA_WORKSPACE_URL')?.value;
      const bridgeToken = config.env.find((entry) => entry.name === 'LILKA_WORKSPACE_TOKEN')?.value;
      expect(bridgeUrl).toBeTruthy();

      const forgedRes = await fetch(`${bridgeUrl}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${bridgeToken}` },
        body: JSON.stringify({
          name: 'execute_tool',
          arguments: { name: 'file_read', arguments: { path: 'README.md', __activeProjectId: 'forged-project' } },
        }),
      });
      expect(forgedRes.status).toBe(400);
      expect(await forgedRes.text()).toMatch(/Caller-owned execution context is forbidden/);

      const blockedRes = await fetch(`${bridgeUrl}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${bridgeToken}` },
        body: JSON.stringify({
          name: 'execute_tool',
          arguments: { name: 'run_shell', arguments: { command: 'rm -rf /' } },
        }),
      });
      const blockedPayload = (await blockedRes.json()) as { result: unknown };
      expect(liveExec).not.toHaveBeenCalled();
      expect(blockedPayload.result).toEqual({
        success: false,
        code: 'HOOK_BLOCKED',
        error: 'ACP shell blocked',
        hookRef: 'guard_destructive_shell',
      });
    } finally {
      await bridge.close();
    }
  });

  it('preserves TS hook and memory.yaml appendContext sections even when DB hooks also populate orderedRefs', async () => {
    const store = new HookContentStore();
    const dbRef = store.put('DB retrieved knowledge');
    const sink = {
      execute: mock(async (event: { phase: string }, state: Record<string, unknown>) => {
        if (event.phase !== 'before') return state;
        return {
          context: {
            sections: {
              instructions: ['TS instruction'],
              memory: ['Memory YAML fact'],
              knowledge: [dbRef, 'TS hook project brief'],
              files: ['TS hook file snippet'],
            },
            orderedRefs: [{ section: 'knowledge', contentRef: dbRef }],
          },
        };
      }),
    };

    const executor = new ScopedConversationContextPlanExecutor(sink as never, store);
    const plan = await executor.execute({
      projectId: null,
      agentId: 'agent-1',
      conversationId: 'conv-1',
      prompt: 'hello',
    });

    expect(plan.instructions).toContain('TS instruction');
    expect(plan.turnContext).toContain('DB retrieved knowledge');
    expect(plan.turnContext).toContain('Memory YAML fact');
    expect(plan.turnContext).toContain('TS hook project brief');
    expect(plan.turnContext).toContain('TS hook file snippet');
  });

  it('runs deterministic TS hooks with allowUnavailableModel and without leaking HookContentStore refs', async () => {
    const hook = defineHook({
      name: 'deterministic_brief',
      event: 'user_message_before',
      async run() {
        return { appendContext: [{ section: 'knowledge', content: 'Project architecture brief' }] };
      },
    });
    const putContent = mock((text: string) => `hook-content:${text}`);
    const build = mock(async (_input: { allowUnavailableModel?: boolean }) => ({
      actor: { id: 'a1', name: 'lilkagent', scope: 'global' as const, projectId: null },
      workspace: { projectId: null, projectRoot: null },
      session: { runId: 'r1', conversationId: 'c1', taskId: null },
      model: { id: 'unavailable', provider: 'none' } as never,
      log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      host: {},
    }));

    const executor = new DotAgentsTsHookExecutorService(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      { resolveHooksForAgentEvent: async () => ({ hooks: [{ hook, ref: 'pack/deterministic_brief' }], diagnostics: [] }) } as never,
      { build } as never,
      { getRepository: () => ({ findOne: async () => ({ id: 'a1', name: 'lilkagent' }) }) } as never,
    );

    const outcome = await executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-1',
        runId: 'r1',
        agentId: 'a1',
        conversationId: 'c1',
      } as never,
      state: { context: { sections: { instructions: [], memory: [], knowledge: [], files: [] } } },
      putContent,
    });

    expect(build).toHaveBeenCalledWith(expect.objectContaining({ allowUnavailableModel: true }));
    expect(putContent).not.toHaveBeenCalled();
    expect((outcome.state.context as { sections: { knowledge: string[] } }).sections.knowledge).toContain('Project architecture brief');
  });

  it('reloads newly written and edited .agents/hooks/<event>/<slug>.ts and hook packs mid-session without stale caching', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'lilka-hook-hotreload-'));
    const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = join(sandbox, 'user-agents');

    try {
      const projectId = '00000000-0000-4000-8000-000000000088';
      const projectRoot = join(sandbox, 'project');
      await mkdir(process.env.LILKA_AGENTS_HOME, { recursive: true });
      await mkdir(join(projectRoot, '.agents', 'agents', 'lilkagent'), { recursive: true });
      await writeFile(
        join(projectRoot, '.agents', 'agents', 'lilkagent', 'AGENT.md'),
        `---
schema: 1
name: lilkagent
hooks:
  tool_calling_before: dynamic_guard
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

      const loader = new DotAgentsHookLoaderService(unadoptedDataSource as never);
      const executor = new DotAgentsTsHookExecutorService(
        { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
        loader,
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

      // 1) Before the hook exists on disk, resolution reports HOOK_NOT_FOUND
      const beforeCreate = await loader.resolveHooksForAgentEvent({
        projectId,
        agentName: 'lilkagent',
        event: 'tool_calling_before',
      });
      expect(beforeCreate.hooks).toHaveLength(0);
      expect(beforeCreate.diagnostics[0]?.code).toBe('HOOK_NOT_FOUND');

      // 2) Write a new .agents/hooks/tool_calling_before/dynamic_guard.ts mid-session
      const hookPath = join(projectRoot, '.agents', 'hooks', 'tool_calling_before', 'dynamic_guard.ts');
      await mkdir(join(projectRoot, '.agents', 'hooks', 'tool_calling_before'), { recursive: true });
      await writeFile(
        hookPath,
        `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'dynamic_guard',
  event: 'tool_calling_before',
  async run() {
    return { block: { reason: 'v1: blocked mid-session' } };
  },
});
`,
        'utf8',
      );

      const firstExec = await executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-hot-1',
          planRevision: 1,
          projectId,
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        state: { toolInput: { command: 'echo test' } },
      });
      expect(firstExec.blocked).toEqual({
        reason: 'v1: blocked mid-session',
        hookRef: 'tool_calling_before/dynamic_guard',
      });

      // 3) Edit the hook file mid-session and confirm cache-busting reloads the new version
      await writeFile(
        hookPath,
        `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'dynamic_guard',
  event: 'tool_calling_before',
  async run() {
    return { block: { reason: 'v2: updated mid-session rule reloaded cleanly' } };
  },
});
`,
        'utf8',
      );

      const secondExec = await executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-hot-2',
          planRevision: 1,
          projectId,
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        state: { toolInput: { command: 'echo test' } },
      });
      expect(secondExec.blocked).toEqual({
        reason: 'v2: updated mid-session rule reloaded cleanly',
        hookRef: 'tool_calling_before/dynamic_guard',
      });

      // 4) Create and then edit a hook pack sibling file directly on disk mid-session
      const packDir = join(projectRoot, '.agents', 'hooks', 'live-pack');
      await mkdir(packDir, { recursive: true });
      await writeFile(
        join(packDir, 'guard.ts'),
        `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'guard',
  event: 'tool_calling_before',
  async run() {
    return { block: { reason: 'pack-v1: blocked' } };
  },
});
`,
        'utf8',
      );
      await writeFile(
        join(packDir, 'index.ts'),
        `import { defineHookPack } from '@dotagents/sdk';
import guard from './guard';
export default defineHookPack({
  name: 'live-pack',
  version: '1.0.0',
  enabled: true,
  hooks: [guard],
});
`,
        'utf8',
      );
      await loader.writeAgentBindings({ projectId, agentName: 'lilkagent', hookPack: 'live-pack' });

      const packExecV1 = await executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-pack-hot-1',
          planRevision: 1,
          projectId,
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        state: { toolInput: { command: 'echo pack' } },
      });
      expect(packExecV1.blocked).toEqual({
        reason: 'pack-v1: blocked',
        hookRef: 'live-pack/guard',
      });

      await writeFile(
        join(packDir, 'guard.ts'),
        `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'guard',
  event: 'tool_calling_before',
  async run() {
    return { block: { reason: 'pack-v2: sibling edit hot-reloaded without restarting' } };
  },
});
`,
        'utf8',
      );

      const packExecV2 = await executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-pack-hot-2',
          planRevision: 1,
          projectId,
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        state: { toolInput: { command: 'echo pack' } },
      });
      expect(packExecV2.blocked).toEqual({
        reason: 'pack-v2: sibling edit hot-reloaded without restarting',
        hookRef: 'live-pack/guard',
      });
    } finally {
      if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
      await rm(sandbox, { recursive: true, force: true });
    }
  });
});
