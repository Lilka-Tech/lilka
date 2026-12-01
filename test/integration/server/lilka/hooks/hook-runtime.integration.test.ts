import { describe, expect, it } from 'bun:test';
import { HookRuntimeCoordinator, HookRuntimeError, type RuntimeAction, type RuntimePlan } from '@/server/lilka/hooks/application/runtime';

const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const action = (overrides: Partial<RuntimeAction> = {}): RuntimeAction => ({
  id: id(1),
  applicable: true,
  expression: 'always',
  config: { kind: 'transform', secret: 'never-trace' },
  failurePolicy: { kind: 'stop' },
  ...overrides,
});
const plan = (actions: RuntimeAction[], event: RuntimePlan['event'] = 'tool_calling_after'): RuntimePlan => ({
  event,
  revision: 'captured-revision',
  definitions: [{ id: 'hook-1', actions }],
});
const runtime = new HookRuntimeCoordinator();

describe('Hook runtime coordinator', () => {
  it('applies a valid effect atomically', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: { toolOutput: { raw: true } },
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] }] }),
    });
    expect(result.state).toEqual({ toolOutput: { raw: false } });
  });
  it('rejects an effect outside the lifecycle boundary without partial mutation', async () => {
    const state = { toolOutput: { raw: true } };
    await expect(
      runtime.execute({
        plan: plan([action()]),
        state,
        executeAction: async () => ({
          effects: [
            { type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] },
            { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
          ],
        }),
      }),
    ).rejects.toMatchObject({ code: 'HOOK_ACTION_FAILED' });
    expect(state).toEqual({ toolOutput: { raw: true } });
  });
  it('continues to the next Action after a continue failure', async () => {
    const calls: string[] = [];
    await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'continue' } }), action({ id: id(2) })]),
      state: {},
      executeAction: async (item) => {
        calls.push(item.id);
        if (item.id === id(1)) throw new Error('boom');
        return {};
      },
    });
    expect(calls).toEqual([id(1), id(2)]);
  });
  it('stops with the Action execution id and stable code', async () => {
    const error = await runtime
      .execute({
        plan: plan([action()]),
        state: {},
        executeAction: async () => {
          throw new Error('PERMISSION_DENIED');
        },
      })
      .catch((caught) => caught as HookRuntimeError);
    expect({ code: error.code, hasExecutionId: error.actionExecutionId.length > 0 }).toEqual({ code: 'PERMISSION_DENIED', hasExecutionId: true });
  });
  it('retries no more than the configured finite count', async () => {
    let attempts = 0;
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
        state: {},
        executeAction: async () => {
          attempts += 1;
          throw new Error('UNAVAILABLE');
        },
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(attempts).toBe(3);
  });
  it('records every retry attempt', async () => {
    let attempts = 0;
    const result = await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
      state: {},
      executeAction: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('UNAVAILABLE');
        return {};
      },
    });
    expect(result.events.map((event) => [event.status, event.attempt])).toEqual([
      ['started', 1],
      ['failed', 1],
      ['started', 2],
      ['failed', 2],
      ['started', 3],
      ['completed', 3],
    ]);
  });
  it('honors cancellation between retry attempts with its exact reason', async () => {
    const controller = new AbortController();
    const events: unknown[] = [];
    const error = await runtime
      .execute({
        plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 1 } })]),
        state: {},
        signal: controller.signal,
        cancellationReason: () => 'user stopped turn',
        sleep: async () => controller.abort(),
        onEvent: (event) => events.push(event),
        executeAction: async () => {
          throw new Error('UNAVAILABLE');
        },
      })
      .catch((caught) => caught as HookRuntimeError);
    expect(error.message).toBe('user stopped turn');
    expect(events.at(-1)).toMatchObject({ status: 'cancelled', cancellationReason: 'user stopped turn', attempt: 2 });
  });
  it('executes the declared fallback once', async () => {
    const calls: string[] = [];
    await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(2) } }), action({ id: id(2) })]),
      state: {},
      executeAction: async (item) => {
        calls.push(item.id);
        if (item.id === id(1)) throw new Error('failed');
        return {};
      },
    });
    expect(calls).toEqual([id(1), id(2)]);
  });
  it('rejects a missing fallback with a stable code', async () => {
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(9) } })]),
        state: {},
        executeAction: async () => {
          throw new Error('failed');
        },
      }),
    ).rejects.toMatchObject({ code: 'HOOK_FALLBACK_NOT_FOUND' });
  });
  it('skips an inapplicable Action without applying effects', async () => {
    let called = false;
    const result = await runtime.execute({
      plan: plan([action({ applicable: false, expression: 'tool.name eq' })]),
      state: { stable: true },
      executeAction: async () => {
        called = true;
        return {};
      },
    });
    expect({ called, state: result.state, event: result.events[0] }).toMatchObject({
      called: false,
      state: { stable: true },
      event: { status: 'skipped', condition: { expression: 'tool.name eq', matched: false } },
    });
  });
  it('continues the core lifecycle for an empty plan', async () => {
    const result = await runtime.execute({
      plan: plan([]),
      state: { stable: true },
      executeAction: async () => {
        throw new Error('not called');
      },
    });
    expect(result).toEqual({ state: { stable: true }, events: [] });
  });
  it('isolates asynchronous reaction failure from completed state', async () => {
    const result = await runtime.execute({
      plan: plan([action()], 'session_end'),
      state: { outcome: 'completed' },
      asynchronousReaction: true,
      executeAction: async () => {
        throw new Error('DOWNSTREAM_FAILED');
      },
    });
    expect({ state: result.state, event: result.events.at(-1) }).toMatchObject({
      state: { outcome: 'completed' },
      event: { status: 'reaction_failed', errorCode: 'DOWNSTREAM_FAILED' },
    });
  });
  it('records safe trace fields with correlated ids and identity', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ identity: { engineId: 'engine-1', toolId: 'tool-1' } }),
    });
    expect(result.events[1]).toMatchObject({
      actionId: id(1),
      planRevision: 'captured-revision',
      event: 'tool_calling_after',
      status: 'completed',
      attempt: 1,
      identity: { engineId: 'engine-1', toolId: 'tool-1' },
    });
    expect(result.events[0]?.hookExecutionId).toBe(result.events[1]?.hookExecutionId);
  });
  it('does not expose Action configuration or protected content in trace', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'add', path: '/content', value: 'protected-memory' }] }] }),
    });
    expect(JSON.stringify(result.events)).not.toContain('protected-memory');
    expect(JSON.stringify(result.events)).not.toContain('never-trace');
  });
  it('records only effect types in trace', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'add', path: '/safe', value: true }] }] }),
    });
    expect(result.events.at(-1)?.effectTypes).toEqual(['tool.output.patch']);
  });
  it('uses the captured plan revision even when external configuration changes', async () => {
    const captured = plan([action()]);
    const result = await runtime.execute({
      plan: captured,
      state: {},
      executeAction: async () => {
        captured.revision = 'mutated-after-capture';
        return {};
      },
    });
    expect(result.events.map((event) => event.planRevision)).toEqual(['captured-revision', 'captured-revision']);
  });
  it('applies multiple valid effects as one resulting state', async () => {
    const result = await runtime.execute({
      plan: plan([action()], 'user_message_before'),
      state: {},
      executeAction: async () => ({
        effects: [
          { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
          { type: 'context.replace', target: 'instructions', contentRef: 'secure:2' },
        ],
      }),
    });
    expect(result.state).toEqual({
      context: { sections: { memory: ['secure:1'] }, orderedRefs: [{ section: 'memory', contentRef: 'secure:1' }], instructions: 'secure:2' },
    });
  });
});

describe('cancellation and fallback recovery boundaries', () => {
  for (const rejects of [false, true])
    it(`cancels an action settling after abort (${rejects ? 'reject' : 'resolve'}) without retry or effects`, async () => {
      const controller = new AbortController();
      const events: string[] = [];
      let calls = 0;
      const state = { toolOutput: { raw: true } };
      await expect(
        runtime.execute({
          plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
          state,
          signal: controller.signal,
          onEvent: (event) => {
            events.push(event.status);
          },
          executeAction: async () => {
            calls++;
            await Promise.resolve();
            controller.abort('user-stop');
            if (rejects) throw new Error('provider stopped');
            return { effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] }] };
          },
        }),
      ).rejects.toMatchObject({ code: 'HOOK_EXECUTION_CANCELLED', message: 'user-stop' });
      expect(calls).toBe(1);
      expect(events).toEqual(['started', 'cancelled']);
      expect(state.toolOutput.raw).toBe(true);
    });
  it('rejects a disabled fallback, while an enabled fallback bypasses its normal condition', async () => {
    for (const enabled of [false, true]) {
      const calls: string[] = [];
      const run = runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(2) } }), action({ id: id(2), enabled, applicable: false })]),
        state: {},
        executeAction: async (item) => {
          calls.push(item.id);
          if (item.id === id(1)) throw new Error('FAIL');
          return {};
        },
      });
      if (enabled) await run;
      else await expect(run).rejects.toMatchObject({ code: 'HOOK_FALLBACK_DISABLED' });
      expect(calls).toEqual(enabled ? [id(1), id(2)] : [id(1)]);
    }
  });
});

it('does not repeat a successful side effect when completed lifecycle persistence fails', async () => {
  let executions = 0;
  await expect(
    runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
      state: {},
      executeAction: async () => {
        executions++;
        return {};
      },
      onEvent: (event) => {
        if (event.status === 'completed') throw new Error('SQLITE_BUSY');
      },
    }),
  ).rejects.toMatchObject({ code: 'HOOK_EVENT_PERSISTENCE_FAILED' });
  expect(executions).toBe(1);
});

it('does not start an action when its start event cannot be persisted, even with continue policy', async () => {
  let executions = 0;
  await expect(
    runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'continue' } }), action({ id: id(2) })]),
      state: {},
      executeAction: async () => {
        executions++;
        return {};
      },
      onEvent: () => {
        throw new Error('SYNTHETIC_WRITER_UNAVAILABLE');
      },
    }),
  ).rejects.toMatchObject({ code: 'HOOK_EVENT_PERSISTENCE_FAILED' });
  expect(executions).toBe(0);
});

it('runs a sequential first step plus its parallel peer, then waits before the next sequential step', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: string[] = [];
  const completed: string[] = [];
  const execution = runtime.execute({
    plan: plan([action({ id: id(1) }), action({ id: id(2), parallel: true }), action({ id: id(3) })]),
    state: {},
    executeAction: async (item) => {
      started.push(item.id);
      if (item.id === id(1) || item.id === id(2)) await gate;
      completed.push(item.id);
      return {};
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(started).toEqual([id(1), id(2)]);
  release();
  await execution;
  expect(completed.slice(0, 2).sort()).toEqual([id(1), id(2)].sort());
  expect(completed).toContain(id(3));
});
