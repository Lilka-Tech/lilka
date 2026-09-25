import { describe, expect, it } from 'bun:test';
import { StableAgentLifecycle, type StableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';

const setup = () => {
  const events: StableLifecycleEvent[] = [];
  return { events, lifecycle: new StableAgentLifecycle({ emit: (event) => events.push(event) }) };
};
describe('stable Agent lifecycle', () => {
  it('emits a root run as session_start then session_end', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3, trigger: 'conversation' }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'session_end']);
  });
  it('emits turn success as agent_message before then after', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3 }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'agent_message_after']);
  });
  it('drops the model boundary entirely (no events)', async () => {
    const s = setup();
    // The model boundary was removed from the domain; a `run` that produces no
    // recognized terminal still emits its mapped session events, but there is no
    // longer any model-scoped emission. Emulate a work unit with no mapped event
    // by using an unmapped context boundary (no operationKind).
    await s.lifecycle.execute({ boundary: 'context', operationId: 'm1', planRevision: 3 }, async () => 1);
    expect(s.events).toHaveLength(0);
  });
  it('skips run error silently (error is not a mapped run event)', async () => {
    const s = setup();
    await expect(
      s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3 }, async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start']);
  });
  it('emits run_cancel before work when already aborted', async () => {
    const s = setup();
    const c = new AbortController();
    c.abort();
    await expect(s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3, signal: c.signal }, async () => 1)).rejects.toThrow(
      'HOOK_LIFECYCLE_CANCELLED',
    );
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'run_cancel']);
  });
  it('emits turn_interrupt after interrupted turn work', async () => {
    const s = setup();
    const c = new AbortController();
    await expect(
      s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3, signal: c.signal }, async () => {
        c.abort();
        return 1;
      }),
    ).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'turn_interrupt']);
  });
  it('distinguishes a subagent run from a session run', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['subagent_start', 'subagent_stop']);
    expect(s.events.map((e) => e.parentRunId)).toEqual(['parent', 'parent']);
  });
  it('marks manual automation provenance', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'manual', planRevision: 4, trigger: 'manual' }, async () => 1);
    expect(s.events[0]?.trigger).toBe('manual');
    expect(s.events[0]?.eventName).toBe('session_start');
  });
  it('marks scheduled automation provenance', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'schedule', planRevision: 4, trigger: 'schedule' }, async () => 1);
    expect(s.events[0]?.trigger).toBe('schedule');
  });
  it('keeps one immutable plan revision across phases', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 9 }, async () => 1);
    expect(s.events.map((e) => e.planRevision)).toEqual([9, 9]);
    expect(s.events.every(Object.isFrozen)).toBe(true);
  });
  it('deduplicates a repeated terminal emission for one operation', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    expect(s.events).toHaveLength(2);
  });
  it('keeps independent operation identities separate', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r2', planRevision: 1 }, async () => 1);
    expect(s.events).toHaveLength(4);
  });
  it('wraps a conversation stream through session_start and session_end', async () => {
    const s = setup();
    const source = (async function* () {
      yield 'chunk';
      return 'done';
    })();
    const wrapped = s.lifecycle.executeStream({ boundary: 'run', operationId: 'conversation', planRevision: 2, trigger: 'conversation' }, source);
    expect(await wrapped.next()).toEqual({ done: false, value: 'chunk' });
    expect(await wrapped.next()).toEqual({ done: true, value: 'done' });
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'session_end']);
  });
  it('wraps a child stream with parent correlation and subagent events', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => `${e.eventName}:${e.parentRunId}`)).toEqual(['subagent_start:parent', 'subagent_stop:parent']);
  });
  it('wraps a manual automation stream', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'manual', planRevision: 1, trigger: 'manual' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => e.trigger)).toEqual(['manual', 'manual']);
  });
  it('wraps a scheduled automation stream', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'schedule', planRevision: 1, trigger: 'schedule' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => e.trigger)).toEqual(['schedule', 'schedule']);
  });
  it('skips a failing run stream error emission (error is not mapped)', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'failure', planRevision: 1 },
      (async function* () {
        yield 'partial';
        throw new Error('failed');
      })(),
    );
    await wrapped.next();
    await expect(wrapped.next()).rejects.toThrow('failed');
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start']);
  });
  it('terminalizes an interrupted turn stream with turn_interrupt exactly once', async () => {
    const s = setup();
    const c = new AbortController();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'turn', operationId: 'cancel', planRevision: 1, signal: c.signal },
      (async function* () {
        yield 'partial';
        return 'done';
      })(),
    );
    await wrapped.next();
    c.abort();
    await expect(wrapped.next()).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'turn_interrupt']);
  });
});
