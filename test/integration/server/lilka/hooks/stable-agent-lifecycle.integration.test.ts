import { describe, expect, it } from 'bun:test';
import { StableAgentLifecycle, type StableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';

const setup = () => {
  const events: StableLifecycleEvent[] = [];
  return { events, lifecycle: new StableAgentLifecycle({ emit: (event) => events.push(event) }) };
};
describe('stable Agent lifecycle', () => {
  it('emits run success exactly once', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3, trigger: 'conversation' }, async () => 1);
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'after']);
  });
  it('emits turn success exactly once', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3 }, async () => 1);
    expect(s.events.map((e) => `${e.boundary}.${e.phase}`)).toEqual(['turn.before', 'turn.after']);
  });
  it('emits model success exactly once', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'model', operationId: 'm1', planRevision: 3 }, async () => 1);
    expect(s.events).toHaveLength(2);
  });
  it('emits error instead of after', async () => {
    const s = setup();
    await expect(
      s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3 }, async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'error']);
  });
  it('emits cancellation before work when already aborted', async () => {
    const s = setup();
    const c = new AbortController();
    c.abort();
    await expect(s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3, signal: c.signal }, async () => 1)).rejects.toThrow(
      'HOOK_LIFECYCLE_CANCELLED',
    );
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'cancel']);
  });
  it('emits cancellation after interrupted model work', async () => {
    const s = setup();
    const c = new AbortController();
    await expect(
      s.lifecycle.execute({ boundary: 'model', operationId: 'm1', planRevision: 3, signal: c.signal }, async () => {
        c.abort();
        return 1;
      }),
    ).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'cancel']);
  });
  it('marks an explicit Engine fallback on the same model boundary', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'model', operationId: 'm2', planRevision: 3, fallback: true }, async () => 1);
    expect(s.events.every((e) => e.fallback === true)).toBe(true);
  });
  it('correlates a child run with its parent', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' }, async () => 1);
    expect(s.events.map((e) => e.parentRunId)).toEqual(['parent', 'parent']);
  });
  it('marks manual automation provenance', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'manual', planRevision: 4, trigger: 'manual' }, async () => 1);
    expect(s.events[0]?.trigger).toBe('manual');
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
    await s.lifecycle.execute({ boundary: 'model', operationId: 'm1', planRevision: 1 }, async () => 1);
    await s.lifecycle.execute({ boundary: 'model', operationId: 'm2', planRevision: 1 }, async () => 1);
    expect(s.events).toHaveLength(4);
  });
  it('wraps a conversation stream through before and after', async () => {
    const s = setup();
    const source = (async function* () {
      yield 'chunk';
      return 'done';
    })();
    const wrapped = s.lifecycle.executeStream({ boundary: 'run', operationId: 'conversation', planRevision: 2, trigger: 'conversation' }, source);
    expect(await wrapped.next()).toEqual({ done: false, value: 'chunk' });
    expect(await wrapped.next()).toEqual({ done: true, value: 'done' });
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'after']);
  });
  it('wraps an Engine stream with the captured revision', async () => {
    const s = setup();
    const source = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'model';
      })();
    const wrapped = s.lifecycle.executeStream({ boundary: 'model', operationId: 'model-call', planRevision: 6 }, source);
    await wrapped.next();
    expect(s.events.map((e) => `${e.boundary}.${e.phase}:${e.planRevision}`)).toEqual(['model.before:6', 'model.after:6']);
  });
  it('wraps a child stream with parent correlation', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events).toEqual([
      { boundary: 'run', phase: 'before', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' },
      { boundary: 'run', phase: 'after', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' },
    ]);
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
  it('terminalizes a failing stream with error exactly once', async () => {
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
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'error']);
  });
  it('terminalizes an interrupted stream with cancel exactly once', async () => {
    const s = setup();
    const c = new AbortController();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'model', operationId: 'cancel', planRevision: 1, signal: c.signal },
      (async function* () {
        yield 'partial';
        return 'done';
      })(),
    );
    await wrapped.next();
    c.abort();
    await expect(wrapped.next()).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.phase)).toEqual(['before', 'cancel']);
  });
});
