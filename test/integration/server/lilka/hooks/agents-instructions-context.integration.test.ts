import { describe, expect, it } from 'bun:test';
import { AgentsInstructionsContextAction, type AgentsInstructionsState } from '@/server/lilka/messages/domain/services/agents-instructions-context-action';

const setup = (initial: AgentsInstructionsState | null = null, readResult: unknown = { contentRef: 'secure:agents', fileId: '/repo/AGENTS.md' }) => {
  let state = initial;
  let reads = 0;
  const action = new AgentsInstructionsContextAction(
    {
      read: async () => state,
      write: async (_id, next) => {
        state = next;
      },
    },
    {
      read: async () => {
        reads += 1;
        if (readResult instanceof Error) throw readResult;
        return readResult as never;
      },
    },
  );
  return { action, state: () => state, reads: () => reads };
};

describe('AGENTS instructions context action', () => {
  it('loads AGENTS.md on first use and returns an append effect', async () => {
    const { action } = setup();
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toMatchObject({
      effect: { type: 'context.append', section: 'instructions', contentRef: 'secure:agents' },
      trace: { fileId: '/repo/AGENTS.md', cacheDecision: 'loaded' },
    });
  });
  it('reuses cached context for the same cwd', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo' })).trace.cacheDecision).toBe('cache-hit');
    expect(reads()).toBe(0);
  });
  it('reloads when cwd changes', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/old' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/new' })).trace.cacheDecision).toBe('loaded');
    expect(reads()).toBe(1);
  });
  it('clears persisted context without reading the file', async () => {
    const { action, state, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo', clear: true })).effect).toBeNull();
    expect(state()).toMatchObject({ contentRef: null, cwd: null });
    expect(reads()).toBe(0);
  });
  it('records a missing file without an append effect', async () => {
    const { action } = setup(null, null);
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toMatchObject({ effect: null, trace: { fileId: null, cacheDecision: 'missing' } });
  });
  it('records read errors without exposing the error or content', async () => {
    const { action } = setup(null, new Error('private file contents'));
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toEqual({ effect: null, trace: { fileId: null, cacheDecision: 'read-error' } });
  });
  it('inherits a side-chat snapshot without re-reading AGENTS.md', async () => {
    const { action, reads } = setup({ contentRef: 'secure:parent', cwd: '/repo', parentConversationId: 'parent' });
    expect(await action.execute({ conversationId: 'child', cwd: '/different' })).toMatchObject({
      effect: { contentRef: 'secure:parent' },
      trace: { cacheDecision: 'side-chat-inherited' },
    });
    expect(reads()).toBe(0);
  });
  it('forces reload for a root conversation', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo', reload: true })).trace.cacheDecision).toBe('loaded');
    expect(reads()).toBe(1);
  });
  it('never places raw instruction content in trace metadata', async () => {
    const { action } = setup();
    expect(JSON.stringify((await action.execute({ conversationId: 'c1', cwd: '/repo' })).trace)).not.toContain('secure:agents');
  });
});
