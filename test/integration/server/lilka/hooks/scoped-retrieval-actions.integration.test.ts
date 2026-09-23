import { describe, expect, it } from 'bun:test';
import { type RetrievalKind, ScopedRetrievalActions } from '@/server/lilka/hooks/outbound/retrieval';

const setup = (missing?: RetrievalKind) => {
  const calls: unknown[] = [];
  const kinds: RetrievalKind[] = ['user-memory', 'project-memory', 'knowledge', 'file', 'vector'];
  const ports = Object.fromEntries(
    kinds
      .filter((kind) => kind !== missing)
      .map((kind) => [kind, { retrieve: async (input: unknown) => (calls.push(input), [{ id: `${kind}-1`, contentRef: 'secure:1' }]) }]),
  );
  return { actions: new ScopedRetrievalActions(ports, { assertAllowed: async (input) => calls.push(['auth', input]) }), calls };
};
const base = { query: 'q', limit: 5, userId: 'user-1', projectId: 'project-1' };

describe('scoped retrieval actions', () => {
  for (const kind of ['user-memory', 'project-memory', 'knowledge', 'file', 'vector'] as const) {
    it(`returns typed ${kind} results with source identity`, async () => {
      const { actions } = setup();
      const result = await actions.execute({ ...base, kind, sourceId: 'source-1' });
      expect(result.items[0]?.source).toEqual({
        kind,
        scope: kind === 'user-memory' ? 'user' : 'project',
        ownerId: kind === 'user-memory' ? 'user-1' : 'project-1',
        sourceId: 'source-1',
      });
    });
  }
  it('preserves User memory ownership', async () => {
    const { actions } = setup();
    expect((await actions.execute({ ...base, kind: 'user-memory' })).items[0]?.source.ownerId).toBe('user-1');
  });
  it('preserves Project memory ownership without leaking the User scope', async () => {
    const { actions } = setup();
    const result = await actions.execute({ ...base, kind: 'project-memory' });
    expect(result.items[0]?.source).toMatchObject({ scope: 'project', ownerId: 'project-1' });
  });
  it('returns an empty typed result and trace', async () => {
    const actions = new ScopedRetrievalActions({ knowledge: { retrieve: async () => [] } }, { assertAllowed: () => undefined });
    expect(await actions.execute({ ...base, kind: 'knowledge' })).toEqual({
      items: [],
      trace: { kind: 'knowledge', scope: 'project', ownerId: 'project-1', resultCount: 0, limit: 5 },
    });
  });
  it('fails explicitly when a source is unavailable', async () => {
    await expect(setup('vector').actions.execute({ ...base, kind: 'vector' })).rejects.toThrow('HOOK_RETRIEVAL_SOURCE_UNAVAILABLE');
  });
  it('checks authorization before retrieval', async () => {
    const { actions, calls } = setup();
    await actions.execute({ ...base, kind: 'knowledge' });
    expect(calls.map((entry) => (Array.isArray(entry) ? entry[0] : 'retrieve'))).toEqual(['auth', 'retrieve']);
  });
  it('does not retrieve after authorization denial', async () => {
    const calls: unknown[] = [];
    const actions = new ScopedRetrievalActions(
      { file: { retrieve: async () => (calls.push('retrieve'), []) } },
      {
        assertAllowed: () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    );
    await expect(actions.execute({ ...base, kind: 'file' })).rejects.toThrow('HOOK_ACTION_PERMISSION_DENIED');
    expect(calls).toEqual([]);
  });
  it('enforces the requested result limit', async () => {
    const actions = new ScopedRetrievalActions(
      { vector: { retrieve: async () => Array.from({ length: 4 }, (_, id) => ({ id: `${id}`, contentRef: `secure:${id}` })) } },
      { assertAllowed: () => undefined },
    );
    expect((await actions.execute({ ...base, kind: 'vector', limit: 2 })).items.map(({ id }) => id)).toEqual(['0', '1']);
  });
  it('rejects invalid limits before touching a source', async () => {
    await expect(setup().actions.execute({ ...base, kind: 'file', limit: 0 })).rejects.toThrow('HOOK_RETRIEVAL_LIMIT_INVALID');
  });
  it('requires Project scope for Project-owned sources', async () => {
    await expect(setup().actions.execute({ query: 'q', limit: 1, userId: 'user-1', kind: 'knowledge' })).rejects.toThrow('HOOK_RETRIEVAL_SCOPE_REQUIRED');
  });
  it('keeps raw retrieved content out of trace metadata', async () => {
    const { actions } = setup();
    const result = await actions.execute({ ...base, kind: 'user-memory' });
    expect(JSON.stringify(result.trace)).not.toContain('secure:1');
  });
});
