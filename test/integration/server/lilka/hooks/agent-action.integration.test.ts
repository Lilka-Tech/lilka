import { describe, expect, it } from 'bun:test';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime';
import { AgentActionAdapter } from '@/server/lilka/hooks/outbound/actions';
import { HookActionConfigSchema } from '@/server/shared/hooks';

const agent = { id: 'a1', engineIds: ['e1'], toolIds: ['t1'], hookOwnerId: 'a1', harness: { toolUseMode: 'progressive' } };
const setup = (target: typeof agent | null = agent) => {
  const calls: unknown[] = [];
  return {
    calls,
    adapter: new AgentActionAdapter(
      { find: async () => target },
      { run: async (input) => (calls.push(input), { runId: 'child-1', output: 'ok' }) },
      { assert: async (value) => calls.push(['capability', value]) },
    ),
  };
};
describe('Agent Action adapter', () => {
  it('resolves supported event variables for the referenced Agent with its Engine plan', async () => {
    const { adapter, calls } = setup();
    const result = await adapter.execute({
      agentId: 'a1',
      inputTemplate: 'Handle {{event.boundary}} {{event.phase}}',
      event: { boundary: 'tool', phase: 'after' },
      parentRunId: 'parent',
      path: [],
    });
    expect((calls[1] as { prompt: string }).prompt).toBe('Handle tool after');
    expect((calls[1] as { agent: typeof agent }).agent.engineIds).toEqual(['e1']);
    expect(result).toMatchObject({ agentId: 'a1', parentRunId: 'parent', runId: 'child-1' });
    expect(JSON.stringify(result)).not.toContain('Handle tool after');
  });
  it('rejects unsupported variables at draft validation and before execution', async () => {
    const invalid = HookActionConfigSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      enabled: true,
      order: 0,
      condition: null,
      kind: 'agent',
      agent: { type: 'agent', id: 'a1' },
      inputTemplate: '{{secret.token}}',
      timeoutMs: 1000,
    });
    expect(invalid.success).toBe(false);
    const { adapter, calls } = setup();
    await expect(
      adapter.execute({ agentId: 'a1', inputTemplate: '{{secret.token}}', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: [] }),
    ).rejects.toThrow('HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED');
    expect(calls.some((call) => typeof call === 'object' && call !== null && 'prompt' in call)).toBe(false);
  });
  it('records correlated Agent execution without the resolved prompt in the trace', async () => {
    const { adapter } = setup();
    const events = [] as unknown[];
    await new HookRuntimeCoordinator().execute({
      plan: {
        event: { boundary: 'tool', phase: 'after' },
        revision: 'revision-1',
        definitions: [
          { id: 'hook-1', actions: [{ id: 'action-1', applicable: true, expression: 'always', config: { kind: 'agent' }, failurePolicy: { kind: 'stop' } }] },
        ],
      },
      state: {},
      onEvent: (event) => {
        events.push(event);
      },
      executeAction: async () => {
        const result = await adapter.execute({
          agentId: 'a1',
          inputTemplate: 'private prompt {{event.phase}}',
          event: { boundary: 'tool', phase: 'after' },
          parentRunId: 'parent',
          path: [],
        });
        return { identity: { agentId: result.agentId, engineId: result.runId } };
      },
    });
    expect(events).toMatchObject([{ status: 'started' }, { status: 'completed', identity: { agentId: 'a1', engineId: 'child-1' } }]);
    expect(JSON.stringify(events)).not.toContain('private prompt after');
  });
  it('runs the referenced normal Agent', async () => {
    expect(
      await setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'parent', path: [] }),
    ).toMatchObject({ agentId: 'a1', output: 'ok' });
  });
  it('passes the Agent Engine sequence unchanged', async () => {
    const { adapter, calls } = setup();
    await adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: [] });
    expect((calls[1] as { agent: typeof agent }).agent.engineIds).toEqual(['e1']);
  });
  it('passes Agent Tools unchanged', async () => {
    const { adapter, calls } = setup();
    await adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: [] });
    expect((calls[1] as { agent: typeof agent }).agent.toolIds).toEqual(['t1']);
  });
  it('passes Agent hooks and Harness unchanged', async () => {
    const result = await setup().adapter.execute({
      agentId: 'a1',
      inputTemplate: 'do',
      event: { boundary: 'tool', phase: 'after' },
      parentRunId: 'p',
      path: [],
    });
    expect(result.hookOwnerId).toBe('a1');
  });
  it('retains parent correlation', async () => {
    expect(
      (await setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'parent', path: [] }))
        .parentRunId,
    ).toBe('parent');
  });
  it('fails for a missing Agent', async () => {
    await expect(
      setup(null).adapter.execute({ agentId: 'missing', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: [] }),
    ).rejects.toThrow('HOOK_AGENT_NOT_FOUND');
  });
  it('honors cancellation before lookup', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      setup().adapter.execute({
        agentId: 'a1',
        inputTemplate: 'do',
        event: { boundary: 'tool', phase: 'after' },
        parentRunId: 'p',
        path: [],
        signal: controller.signal,
      }),
    ).rejects.toThrow('HOOK_AGENT_ACTION_CANCELLED');
  });
  it('propagates capability validation failure without running', async () => {
    const adapter = new AgentActionAdapter(
      { find: async () => agent },
      {
        run: async () => {
          throw new Error('ran');
        },
      },
      {
        assert: () => {
          throw new Error('ENGINE_CAPABILITY_UNSUPPORTED');
        },
      },
    );
    await expect(
      adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: [] }),
    ).rejects.toThrow('ENGINE_CAPABILITY_UNSUPPORTED');
  });
  it('records the recursion cycle path', async () => {
    await expect(
      setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { boundary: 'tool', phase: 'after' }, parentRunId: 'p', path: ['root', 'a1'] }),
    ).rejects.toThrow('HOOK_AGENT_RECURSION:root>a1>a1');
  });
  it('enforces the finite delegation depth', async () => {
    await expect(
      new AgentActionAdapter({ find: async () => agent }, { run: async () => ({ runId: 'x', output: null }) }, { assert: () => undefined }, 2).execute({
        agentId: 'a1',
        inputTemplate: 'do',
        event: { boundary: 'tool', phase: 'after' },
        parentRunId: 'p',
        path: ['root', 'other'],
      }),
    ).rejects.toThrow('HOOK_AGENT_RECURSION');
  });
});
