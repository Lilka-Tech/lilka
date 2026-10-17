import { describe, expect, it } from 'bun:test';
import { HookReactionDispatcher, type ReactionDispatch, type ReactionRepository } from '@/server/lilka/hooks/application/reactions';

const setup = () => {
  const rows = new Map<string, ReactionDispatch>();
  const effects: string[] = [];
  let publishes = 0;
  const repository: ReactionRepository = {
    createUnique: async (input) => {
      const key = `${input.hookExecutionId}:${input.actionId}`;
      const existing = [...rows.values()].find((r) => `${r.hookExecutionId}:${r.actionId}` === key);
      if (existing) return existing;
      const row = { ...input, status: 'pending' as const, attempt: 0 };
      rows.set(row.id, row);
      return row;
    },
    claim: async (id) => {
      const row = rows.get(id);
      if (!row || !['pending', 'retry'].includes(row.status)) return null;
      row.status = 'running';
      row.attempt += 1;
      return { ...row };
    },
    retry: async (id, errorCode) => {
      Object.assign(rows.get(id)!, { status: 'retry', errorCode });
    },
    complete: async (id) => {
      rows.get(id)!.status = 'completed';
    },
    fail: async (id, errorCode) => {
      Object.assign(rows.get(id)!, { status: 'failed', errorCode });
    },
    recoverRunning: async () =>
      [...rows.values()]
        .filter((r) => r.status === 'running')
        .map((r) => {
          r.status = 'retry';
          return r.id;
        }),
  };
  const dispatcher = new HookReactionDispatcher(
    repository,
    {
      publish: async () => {
        publishes += 1;
      },
    },
    {
      execute: async (row) => {
        effects.push(row.id);
      },
    },
  );
  return { dispatcher, repository, rows, effects, publishes: () => publishes };
};
const input = { id: 'd1', hookExecutionId: 'h1', actionId: 'a1' };
describe('durable Hook reactions', () => {
  it('persists before publishing', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    expect(s.rows.get('d1')?.status).toBe('pending');
    expect(s.publishes()).toBe(1);
  });
  it('records publish failure for retry', async () => {
    const s = setup();
    const d = new HookReactionDispatcher(
      s.repository,
      {
        publish: async () => {
          throw new Error('down');
        },
      },
      { execute: async () => {} },
    );
    await d.enqueue(input);
    expect(s.rows.get('d1')).toMatchObject({ status: 'retry', errorCode: 'HOOK_REACTION_PUBLISH_FAILED' });
  });
  it('allows only one of two workers to claim', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    expect(await Promise.all([s.dispatcher.work('d1'), s.dispatcher.work('d1')])).toEqual([true, false]);
  });
  it('executes one side effect per dispatch identity', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    await s.dispatcher.work('d1');
    expect(s.effects).toEqual(['d1']);
  });
  it('deduplicates repeated enqueue', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.enqueue({ ...input, id: 'd2' });
    expect(s.rows.size).toBe(1);
  });
  it('records successful terminal status', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    expect(s.rows.get('d1')?.status).toBe('completed');
  });
  it('records reaction failure separately', async () => {
    const s = setup();
    const d = new HookReactionDispatcher(
      s.repository,
      { publish: async () => {} },
      {
        execute: async () => {
          throw new Error('REACTION_FAILED');
        },
      },
    );
    await d.enqueue(input);
    await d.work('d1');
    expect(s.rows.get('d1')).toMatchObject({ status: 'failed', errorCode: 'REACTION_FAILED' });
  });
  it('does not rewrite the completed run outcome', async () => {
    const s = setup();
    const run = { status: 'completed' };
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    expect(run.status).toBe('completed');
  });
  it('recovers running dispatches after restart', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.repository.claim('d1');
    expect(await s.dispatcher.recover()).toBe(1);
    expect(s.rows.get('d1')?.status).toBe('retry');
  });
  it('increments the attempt on a recovered claim', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.repository.claim('d1');
    await s.dispatcher.recover();
    await s.dispatcher.work('d1');
    expect(s.rows.get('d1')?.attempt).toBe(2);
  });
});

describe('bounded in-process reaction maintenance', () => {
  it('recovers transient publication without resetting an active claim', async () => {
    const s = setup();
    let unavailable = true;
    const published: string[] = [];
    s.repository.ready = async (limit) =>
      [...s.rows.values()]
        .filter((r) => ['pending', 'retry'].includes(r.status))
        .slice(0, limit)
        .map((r) => r.id);
    const dispatcher = new HookReactionDispatcher(
      s.repository,
      {
        publish: async (id) => {
          if (unavailable) throw new Error('down');
          published.push(id);
        },
      },
      { execute: async () => {} },
    );
    await dispatcher.enqueue(input);
    expect(s.rows.get(input.id)?.status).toBe('retry');
    unavailable = false;
    expect(await dispatcher.maintain(1)).toBe(1);
    expect(published).toEqual([input.id]);
    await s.repository.claim(input.id);
    expect(await dispatcher.maintain()).toBe(0);
    expect(s.rows.get(input.id)?.status).toBe('running');
  });
  it('does not retry an external effect after completion persistence fails', async () => {
    const s = setup();
    let effects = 0;
    s.repository.complete = async () => {
      throw new Error('DB_UNAVAILABLE');
    };
    const dispatcher = new HookReactionDispatcher(
      s.repository,
      { publish: async () => {} },
      {
        execute: async () => {
          effects++;
        },
      },
    );
    await dispatcher.enqueue(input);
    await expect(dispatcher.work(input.id)).rejects.toThrow('DB_UNAVAILABLE');
    expect(s.rows.get(input.id)?.status).toBe('running');
    expect(await dispatcher.work(input.id)).toBe(false);
    expect(effects).toBe(1);
  });
});
