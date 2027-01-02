import { describe, expect, it } from 'bun:test';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';

function fixture(output: unknown, owner: 'native' | 'acp' = 'native') {
  const events: any[] = [];
  const errors: string[] = [];
  const sink = {
    execute: async (event: any, state: any) => {
      events.push(event);
      return state;
    },
  };
  const adapter = new ToolSetBuilderAdapter({ debug() {}, warn() {} } as any, {} as any, {} as any, undefined, undefined, undefined, {
    get: (token: any) => (token === ScopedLifecycleSink ? sink : { recordToolError: (id: string) => errors.push(id) }),
  } as any);
  const tools = (adapter as any).withNativeLifecycle(
    { execute_tool: { execute: async () => output } },
    { generationRunId: 'run-a', agentId: 'agent-a', projectId: 'project-a', toolLifecycleOwner: owner },
  );
  return { tools, events, errors };
}
describe('native tools share effective lifecycle', () => {
  it('observes discovered execution failure once with original call identity', async () => {
    const f = fixture({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' });
    expect(await f.tools.execute_tool.execute({ name: 'script' }, { toolCallId: 'call-a' })).toEqual({
      success: false,
      error: 'exit 7',
      code: 'SCRIPT_EXIT_FAILED',
    });
    expect(f.events.map((event) => [event.phase, event.operationId, event.toolName])).toEqual([
      ['before', 'call-a', 'script'],
      ['error', 'call-a', 'script'],
    ]);
    expect(f.errors).toEqual(['run-a']);
  });
  it('does not double-wrap tools owned by the ACP bridge', async () => {
    const f = fixture({ value: 'marker' }, 'acp');
    expect(await f.tools.execute_tool.execute({ name: 'script' })).toEqual({ value: 'marker' });
    expect(f.events).toEqual([]);
  });
  it('keeps an expected domain negative on the after path', async () => {
    const f = fixture({ success: false, found: false });
    await f.tools.execute_tool.execute({ name: 'query' });
    expect(f.events.map((event) => event.phase)).toEqual(['before', 'after']);
    expect(f.errors).toEqual([]);
  });

  it('unwraps execute_tools single-tool calls, preserves code_mode payloads intact, and forwards isStreamingCall', async () => {
    const events: any[] = [];
    const receivedInputs: unknown[] = [];
    const sink = {
      execute: async (event: any, state: any) => {
        events.push({ phase: event.phase, toolName: event.toolName, toolInput: state.toolInput });
        if (event.phase === 'before' && event.toolName === 'file_read') {
          return { ...state, toolInput: { ...state.toolInput, rewritten: true } };
        }
        return state;
      },
    };
    const adapter = new ToolSetBuilderAdapter({ debug() {}, warn() {} } as any, {} as any, {} as any, undefined, undefined, undefined, {
      get: (token: any) => (token === ScopedLifecycleSink ? sink : { recordToolError() {} }),
    } as any);
    const rawExecute = Object.assign(
      (input: any) => {
        receivedInputs.push(input);
        if (input?.code_mode === true || input?.name === 'create_task') {
          return (async function* () {
            yield { progress: input?.code_mode ? 'code' : 'line' };
            yield { done: true };
          })();
        }
        return Promise.resolve({ ok: true });
      },
      {
        isStreamingCall: (input: any) => Boolean(input?.code_mode === true || input?.name === 'create_task'),
      },
    );

    const tools = (adapter as any).withNativeLifecycle(
      { execute_tools: { execute: rawExecute } },
      { generationRunId: 'run-b', agentId: 'agent-b', projectId: 'project-b', toolLifecycleOwner: 'native' },
    );

    // 1. Single-tool async call unwraps toolName and rewraps patched inner args
    await tools.execute_tools.execute({ name: 'file_read', args: { path: 'a.ts' } }, { toolCallId: 'c1' });
    expect(receivedInputs[0]).toEqual({ name: 'file_read', args: { path: 'a.ts', rewritten: true } });

    // 2. Code-mode streaming call keeps toolName='execute_tools' and leaves code/code_mode untouched
    const cmItems: unknown[] = [];
    for await (const item of tools.execute_tools.execute({ code_mode: true, code: 'return 42;', timeoutMs: 5000 }, { toolCallId: 'c2' })) {
      cmItems.push(item);
    }
    expect(cmItems).toEqual([{ progress: 'code' }, { done: true }]);
    expect(receivedInputs[1]).toEqual({ code_mode: true, code: 'return 42;', timeoutMs: 5000 });

    // 3. Single-tool streaming call (e.g. create_task) streams through withNativeLifecycle with unwrapped toolName
    const lineItems: unknown[] = [];
    for await (const item of tools.execute_tools.execute({ name: 'create_task', args: { lineId: 'l1' } }, { toolCallId: 'c3' })) {
      lineItems.push(item);
    }
    expect(lineItems).toEqual([{ progress: 'line' }, { done: true }]);

    expect(events.map((e) => [e.phase, e.toolName])).toEqual([
      ['before', 'file_read'],
      ['after', 'file_read'],
      ['before', 'execute_tools'],
      ['after', 'execute_tools'],
      ['before', 'create_task'],
      ['after', 'create_task'],
    ]);
  });
});
