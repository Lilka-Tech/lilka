import { describe, expect, it } from 'bun:test';
import { ContextHookComposer } from '@/server/lilka/messages/domain/services/context-hooks';

const action = (patch: unknown, calls: string[], id: string) => ({ run: async () => (calls.push(id), patch as never) });
const initial = { sections: ['history'], tokens: 10, metadata: { projectId: 'p1' } };

describe('context Hook composer', () => {
  it('executes Actions in declared order', async () => {
    const calls: string[] = [];
    const composer = new ContextHookComposer({ a: action({ op: 'append', value: 'a' }, calls, 'a'), b: action({ op: 'append', value: 'b' }, calls, 'b') });
    expect(
      (
        await composer.compose(initial, [
          { id: 'b', kind: 'retrieve' },
          { id: 'a', kind: 'inject' },
        ])
      ).context.sections,
    ).toEqual(['history', 'b', 'a']);
    expect(calls).toEqual(['b', 'a']);
  });
  it('skips compression below the declared threshold', async () => {
    const result = await new ContextHookComposer({ compress: { run: async () => ({ op: 'replace', sections: ['summary'] }) } }).compose(initial, [
      { id: 'compress', kind: 'compress', whenTokensAtLeast: 11 },
    ]);
    expect(result).toMatchObject({ context: { sections: ['history'] }, trace: [{ status: 'skipped' }] });
  });
  it('compresses at the declared threshold', async () => {
    const result = await new ContextHookComposer({ compress: { run: async () => ({ op: 'replace', sections: ['summary'] }) } }).compose(initial, [
      { id: 'compress', kind: 'compress', whenTokensAtLeast: 10 },
    ]);
    expect(result.context.sections).toEqual(['summary']);
  });
  it('filters context to validated indexes', async () => {
    const composer = new ContextHookComposer({ filter: { run: async () => ({ op: 'filter', indexes: [1] }) } });
    expect((await composer.compose({ ...initial, sections: ['a', 'b'] }, [{ id: 'filter', kind: 'filter' }])).context.sections).toEqual(['b']);
  });
  it('injects retrieved content in place', async () => {
    const composer = new ContextHookComposer({ inject: { run: async () => ({ op: 'append', value: 'memory' }) } });
    expect((await composer.compose(initial, [{ id: 'inject', kind: 'inject' }])).context.sections).toEqual(['history', 'memory']);
  });
  it('rejects out-of-range filter indexes', async () => {
    const composer = new ContextHookComposer({ filter: { run: async () => ({ op: 'filter', indexes: [2] }) } });
    await expect(composer.compose(initial, [{ id: 'filter', kind: 'filter' }])).rejects.toThrow('HOOK_CONTEXT_PATCH_INVALID');
  });
  it('rejects malformed replacement values', async () => {
    const composer = new ContextHookComposer({ bad: { run: async () => ({ op: 'replace', sections: [42] }) as never } });
    await expect(composer.compose(initial, [{ id: 'bad', kind: 'compress' }])).rejects.toThrow('HOOK_CONTEXT_PATCH_INVALID');
  });
  it('uses the configured Engine fallback for an unavailable Action', async () => {
    const composer = new ContextHookComposer({}, { run: async () => ({ op: 'append', value: 'fallback' }) });
    expect(await composer.compose(initial, [{ id: 'agent-compressor', kind: 'compress' }])).toMatchObject({
      context: { sections: ['history', 'fallback'] },
      trace: [{ status: 'fallback' }],
    });
  });
  it('fails explicitly when neither Action nor fallback is available', async () => {
    await expect(new ContextHookComposer({}).compose(initial, [{ id: 'missing', kind: 'retrieve' }])).rejects.toThrow('HOOK_CONTEXT_ACTION_UNAVAILABLE');
  });
  it('does not mutate the input context', async () => {
    await new ContextHookComposer({ inject: { run: async () => ({ op: 'append', value: 'memory' }) } }).compose(initial, [{ id: 'inject', kind: 'inject' }]);
    expect(initial.sections).toEqual(['history']);
  });
  it('passes a frozen snapshot to every Action', async () => {
    let frozen = false;
    await new ContextHookComposer({
      inspect: {
        run: async (input) => {
          frozen = Object.isFrozen(input) && Object.isFrozen(input.sections);
          return null;
        },
      },
    }).compose(initial, [{ id: 'inspect', kind: 'filter' }]);
    expect(frozen).toBe(true);
  });
  it('cancels before the first Action without publishing context', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new ContextHookComposer({ a: { run: async () => ({ op: 'append', value: 'x' }) } }).compose(initial, [{ id: 'a', kind: 'inject' }], controller.signal),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(initial.sections).toEqual(['history']);
  });
  it('discards intermediate context when cancellation arrives during an Action', async () => {
    const controller = new AbortController();
    const composer = new ContextHookComposer({
      a: { run: async () => ({ op: 'append', value: 'a' }) },
      b: { run: async () => (controller.abort(), { op: 'append', value: 'b' }) },
    });
    await expect(
      composer.compose(
        initial,
        [
          { id: 'a', kind: 'inject' },
          { id: 'b', kind: 'inject' },
        ],
        controller.signal,
      ),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(initial.sections).toEqual(['history']);
  });
  it('records an applied trace for a no-op Action', async () => {
    expect((await new ContextHookComposer({ noop: { run: async () => null } }).compose(initial, [{ id: 'noop', kind: 'filter' }])).trace).toEqual([
      { id: 'noop', status: 'applied' },
    ]);
  });
});
