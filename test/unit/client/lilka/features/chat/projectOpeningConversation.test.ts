import { describe, expect, it, mock } from 'bun:test';
import {
  createProjectOpeningIntentRegistry,
  createProjectOpeningRegistry,
  shouldBindProjectConversation,
} from '@/client/lilka/features/chat/projectOpeningConversation';

describe('project opening mutation de-duplication registry', () => {
  it('shares in-flight creation across duplicate mounts and keeps the persisted result for refetch/remount', async () => {
    const open = createProjectOpeningRegistry<{ id: string }>();
    let resolve!: (value: { id: string }) => void;
    const create = mock(
      () =>
        new Promise<{ id: string }>((done) => {
          resolve = done;
        }),
    );
    const firstMount = open('project-a', 'opening-1', create);
    const strictModeMount = open('project-a', 'opening-1', create);
    expect(firstMount).toBe(strictModeMount);
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    resolve({ id: 'persisted-conversation' });
    expect(await strictModeMount).toEqual({ id: 'persisted-conversation' });
    expect(await open('project-a', 'opening-1', create)).toEqual({ id: 'persisted-conversation' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('creates a new conversation for each explicit opening and isolates projects', async () => {
    const open = createProjectOpeningRegistry<{ id: string }>();
    let count = 0;
    const create = mock(async () => ({ id: `conversation-${++count}` }));
    expect(await open('project-a', 'opening-1', create)).toEqual({ id: 'conversation-1' });
    expect(await open('project-a', 'opening-2', create)).toEqual({ id: 'conversation-2' });
    expect(await open('project-b', 'opening-2', create)).toEqual({ id: 'conversation-3' });
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('retains a delayed opening through repository query changes and state loss', async () => {
    const intent = createProjectOpeningIntentRegistry();
    const open = createProjectOpeningRegistry<{ id: string }>();
    let resolve!: (value: { id: string }) => void;
    const create = mock(
      () =>
        new Promise<{ id: string }>((done) => {
          resolve = done;
        }),
    );
    const token = intent('project-a', 'explicit-opening', 'history-1');
    const first = open('project-a', token, create);
    const updated = intent('project-a', null, 'history-2-after-repository-change');
    const second = open('project-a', updated, create);
    expect(updated).toBe(token);
    expect(second).toBe(first);
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    resolve({ id: 'persisted-once' });
    expect(await second).toEqual({ id: 'persisted-once' });
    expect(intent('project-a', 'explicit-next-opening', 'history-3')).not.toBe(token);
    expect(intent('project-b', null, 'history-4')).not.toBe(token);
  });

  it('retains a direct-link opening token across query-only navigations', () => {
    const intent = createProjectOpeningIntentRegistry();
    expect(intent('project-a', null, 'direct-link')).toBe('direct-link');
    expect(intent('project-a', null, 'new-key-for-repository')).toBe('direct-link');
  });

  it('does not retry a failed opening on rerender but allows an explicit new attempt', async () => {
    const open = createProjectOpeningRegistry<{ id: string }>();
    const create = mock(async () => {
      throw new Error('creation failed');
    });
    await expect(open('project-a', 'opening-1', create)).rejects.toThrow('creation failed');
    await expect(open('project-a', 'opening-1', create)).rejects.toThrow('creation failed');
    expect(create).toHaveBeenCalledTimes(1);
    expect(await open('project-a', 'opening-2', async () => ({ id: 'retry' }))).toEqual({ id: 'retry' });
  });
});

describe('project agent binding scope', () => {
  it('never binds or blocks a global conversation or a conversation from the previous project', () => {
    expect(shouldBindProjectConversation({ kind: 'agent', projectId: null, targetId: null }, null)).toBe(false);
    expect(shouldBindProjectConversation({ kind: 'agent', projectId: 'project-a', targetId: null }, 'project-b')).toBe(false);
    expect(shouldBindProjectConversation(undefined, 'project-b')).toBe(false);
  });
  it('binds only the visible project unbound agent conversation', () => {
    expect(shouldBindProjectConversation({ kind: 'agent', projectId: 'project-a', targetId: null }, 'project-a')).toBe(true);
    expect(shouldBindProjectConversation({ kind: 'agent', projectId: 'project-a', targetId: 'existing-agent' }, 'project-a')).toBe(false);
    expect(shouldBindProjectConversation({ kind: 'agency', projectId: 'project-a', targetId: null }, 'project-a')).toBe(false);
  });
});
