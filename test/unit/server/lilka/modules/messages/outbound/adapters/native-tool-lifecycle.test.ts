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
  const adapter = new ToolSetBuilderAdapter({ debug() {}, warn() {} } as any, {} as any, {} as any, {} as any, undefined, undefined, undefined, {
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
});
