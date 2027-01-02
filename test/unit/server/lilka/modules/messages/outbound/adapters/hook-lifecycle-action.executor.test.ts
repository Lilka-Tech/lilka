import { describe, expect, it, mock } from 'bun:test';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import type { EmittableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';

const ACTION_ID = '00000000-0000-4000-8000-000000000901';
const TOOL_ID = '00000000-0000-4000-8000-000000000902';

const TOOL_AFTER_EVENT: EmittableLifecycleEvent = {
  boundary: 'tool',
  phase: 'after',
  operationId: 'op-1',
  eventName: 'tool_calling_after',
  toolName: 'run_shell',
  toolStatus: 'success',
  conversationId: 'conv-1',
  projectId: 'proj-1',
  agentId: 'agent-1',
};

function createExecutorForToolAction(toolResult: unknown) {
  const executedPayloads: Array<Record<string, unknown>> = [];
  const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
    dataSource: {
      getRepository: (entity: { name?: string }) => {
        if (entity?.name === 'ToolEntity') {
          return { findOneBy: async () => ({ id: TOOL_ID, name: 'rtk_filter_text', kind: 'builtin', projectId: null }) };
        }
        return { exist: async () => true };
      },
    },
    tools: {
      get: () => ({ execute: async () => toolResult }),
    },
    discovery: {
      execute: mock(async (_name: string, payload: Record<string, unknown>) => {
        executedPayloads.push(payload);
        return toolResult;
      }),
    },
  }) as HookLifecycleActionExecutor & {
    resolveHookTemplate(template: string, event: EmittableLifecycleEvent, state: Record<string, unknown>): string;
  };
  return { executor, executedPayloads };
}

describe('HookLifecycleActionExecutor tool_calling_after template & output patch safety', () => {
  it('extracts string .output from wrapped and unwrapped object tool results instead of "[object Object]"', () => {
    const { executor } = createExecutorForToolAction({ output: 'ok' });

    const wrapped = executor.resolveHookTemplate('value={{tool.output}}', TOOL_AFTER_EVENT, {
      toolOutput: {
        output: { output: 'test passed\n', stdout: 'test passed\n', stderr: '', exitCode: 0, signal: null, timedOut: false },
      },
    });
    expect(wrapped).toBe('value=test passed\n');

    const unwrapped = executor.resolveHookTemplate('value={{tool.output}}', TOOL_AFTER_EVENT, {
      toolOutput: { output: 'direct output', stdout: 'direct output', stderr: '', exitCode: 0 },
    });
    expect(unwrapped).toBe('value=direct output');

    const jsonObject = executor.resolveHookTemplate('value={{tool.output}}', TOOL_AFTER_EVENT, {
      toolOutput: { output: { files: ['src/a.ts'], count: 1 } },
    });
    expect(jsonObject).toBe('value={"files":["src/a.ts"],"count":1}');
    expect(jsonObject).not.toContain('[object Object]');
  });

  it('parses JSON inputTemplate safely with newlines/quotes and preserves sibling fields on object tool outputs', async () => {
    const { executor, executedPayloads } = createExecutorForToolAction({ output: 'filtered summary' });
    const rawShellResult = {
      output: 'line 1\n"quoted" line 2\n',
      stdout: 'line 1\n"quoted" line 2\n',
      stderr: 'warn: minor',
      exitCode: 0,
      signal: null,
      timedOut: false,
    };

    const coordinator = new HookRuntimeCoordinator();
    const { state } = await coordinator.execute({
      plan: {
        event: 'tool_calling_after',
        revision: 'rev-1',
        definitions: [
          {
            id: 'def-1',
            actions: [
              {
                id: ACTION_ID,
                applicable: true,
                enabled: true,
                expression: 'tool.name == "run_shell"',
                config: {
                  id: ACTION_ID,
                  kind: 'tool',
                  enabled: true,
                  order: 0,
                  condition: null,
                  tool: { type: 'tool', id: TOOL_ID },
                  inputTemplate: '{"text":"{{tool.output}}"}',
                },
                failurePolicy: { kind: 'stop' },
              },
            ],
          },
        ],
      },
      state: { toolOutput: { output: rawShellResult } },
      executeAction: (action, ctx) => executor.execute(action, TOOL_AFTER_EVENT, { user: 'u1', project: 'proj-1', agent: 'agent-1' }, ctx.state),
    });

    expect(executedPayloads).toEqual([{ text: 'line 1\n"quoted" line 2\n' }]);
    expect(state.toolOutput).toEqual({
      output: {
        output: 'filtered summary',
        stdout: 'line 1\n"quoted" line 2\n',
        stderr: 'warn: minor',
        exitCode: 0,
        signal: null,
        timedOut: false,
      },
    });
  });

  it('replaces string tool outputs cleanly without wrapping them in an extra object', async () => {
    const { executor, executedPayloads } = createExecutorForToolAction('compact file contents');

    const coordinator = new HookRuntimeCoordinator();
    const { state } = await coordinator.execute({
      plan: {
        event: 'tool_calling_after',
        revision: 'rev-1',
        definitions: [
          {
            id: 'def-1',
            actions: [
              {
                id: ACTION_ID,
                applicable: true,
                enabled: true,
                expression: 'tool.name == "file_read"',
                config: {
                  id: ACTION_ID,
                  kind: 'tool',
                  enabled: true,
                  order: 0,
                  condition: null,
                  tool: { type: 'tool', id: TOOL_ID },
                  inputTemplate: '{"text":"{{tool.output}}"}',
                },
                failurePolicy: { kind: 'stop' },
              },
            ],
          },
        ],
      },
      state: { toolOutput: { output: 'original file contents' } },
      executeAction: (action, ctx) => executor.execute(action, TOOL_AFTER_EVENT, { user: 'u1', project: 'proj-1', agent: 'agent-1' }, ctx.state),
    });

    expect(executedPayloads).toEqual([{ text: 'original file contents' }]);
    expect(state.toolOutput).toEqual({ output: 'compact file contents' });
  });
});
