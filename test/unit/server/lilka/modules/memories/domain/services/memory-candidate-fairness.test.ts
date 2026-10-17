import { Database } from 'bun:sqlite';
import { expect, it, setSystemTime } from 'bun:test';
import { MemoryCandidateService } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { MemoryCandidateWorker } from '@/server/lilka/memories/domain/services/memory-candidate-worker.service';
import { MemoryEnginePipelineService } from '@/server/lilka/memories/domain/services/memory-engine-pipeline.service';

function fixture() {
  const sqlite = new Database(':memory:');
  sqlite.run('CREATE TABLE memory_candidates(id TEXT, scope TEXT, state TEXT, payload TEXT)');
  const db = {
    query: async (sql: string, args: any[] = []) => (/^\s*SELECT/.test(sql) ? sqlite.query(sql).all(...args) : sqlite.query(sql).run(...args)),
    getRepository: () => ({ findOne: async () => ({ id: 'user' }) }),
  };
  const candidates = new MemoryCandidateService(db as any, {} as any, {} as any, {} as any);
  candidates.initialize = async () => {};
  const add = (id: string, scope: string, extra: any = {}) =>
    sqlite.run('INSERT INTO memory_candidates VALUES(?,?,?,?)', [
      id,
      scope,
      'pending',
      JSON.stringify({ id, scope, principalId: 'user', state: 'pending', input: {}, ...extra }),
    ]);
  return { sqlite, candidates, add };
}

it('resumes healthy scopes behind 205 blocked rows and never drains another principal', async () => {
  const { sqlite, candidates, add } = fixture();
  try {
    for (let i = 0; i < 205; i++) add(String(i).padStart(4, '0'), 'project:blocked');
    add('9000', 'project:healthy');
    add('9999', 'project:foreign', { principalId: 'someone-else' });
    const calls: string[] = [];
    const worker = new MemoryCandidateWorker(
      candidates,
      { principal: async () => 'user', assertProject: async (id: string) => ({ id }) } as any,
      {
        drain: async (input: any) => {
          calls.push(input.scope.id);
          if (input.scope.id === 'blocked') throw new Error('unavailable');
        },
      } as any,
    );
    await worker.tick();
    expect(calls).toEqual(['blocked', 'healthy']);
  } finally {
    sqlite.close();
  }
});

it('bounds each tick to 100 stores and advances its cursor rather than starving later stores', async () => {
  const { sqlite, candidates, add } = fixture();
  try {
    for (let i = 0; i < 205; i++) add(String(i), `project:${String(i).padStart(4, '0')}`);
    const calls: string[] = [];
    const worker = new MemoryCandidateWorker(
      candidates,
      { principal: async () => 'user', assertProject: async (id: string) => ({ id }) } as any,
      {
        drain: async (input: any) => {
          calls.push(input.scope.id);
        },
      } as any,
    );
    await worker.tick();
    expect(calls).toHaveLength(100);
    await worker.tick();
    expect(calls).toHaveLength(200);
    await worker.tick();
    expect(calls).toHaveLength(205);
    expect(new Set(calls).size).toBe(205);
  } finally {
    sqlite.close();
  }
});

it('pipeline reaches eligible candidates after 205 delayed retries in the same store and excludes foreign principal', async () => {
  const { sqlite, candidates, add } = fixture();
  try {
    for (let i = 0; i < 205; i++) add(String(i).padStart(4, '0'), 'project:healthy', { result: { nextRetryAt: new Date(Date.now() + 60000).toISOString() } });
    add('9000', 'project:healthy');
    add('9999', 'project:healthy', { principalId: 'someone-else' });
    const calls: string[] = [];
    const pipeline = new MemoryEnginePipelineService(
      {} as any,
      candidates,
      {} as any,
      {} as any,
      {} as any,
      { withStoreExclusive: async (_: any, fn: any) => fn() } as any,
      {} as any,
    );
    (pipeline as any).apply = async (_: any, candidate: any) => {
      calls.push(candidate.id);
      return 'consolidated';
    };
    const result = await pipeline.drain({ backend: 'operational', scope: { type: 'project', id: 'healthy' }, project: { id: 'healthy' } } as any);
    expect(calls).toEqual(['9000']);
    expect(result.consolidated).toBe(1);
  } finally {
    sqlite.close();
  }
});

it('rotates recurring failures behind untouched work even when their cooldown expires before the next tick', async () => {
  const { sqlite, candidates, add } = fixture();
  const start = new Date('2026-10-17T12:00:00Z');
  setSystemTime(start);
  try {
    for (let i = 0; i < 100; i++) add(String(i).padStart(4, '0'), 'project:healthy', { updatedAt: '2026-10-17T11:00:00Z', revision: 1 });
    add('9999', 'project:healthy', { updatedAt: '2026-10-17T11:00:00Z', revision: 1 });
    candidates.transition = async (_input: any, id: string, _revision: number, state: any, result: any) => {
      const row = sqlite.query('SELECT payload FROM memory_candidates WHERE id=?').get(id) as { payload: string };
      const value = { ...JSON.parse(row.payload), state, result, updatedAt: new Date().toISOString() };
      sqlite.run('UPDATE memory_candidates SET state=?, payload=? WHERE id=?', [state, JSON.stringify(value), id]);
      return value;
    };
    const calls: string[] = [];
    const pipeline = new MemoryEnginePipelineService(
      {} as any,
      candidates,
      {} as any,
      {} as any,
      {} as any,
      { withStoreExclusive: async (_: any, fn: any) => fn() } as any,
      {} as any,
    );
    (pipeline as any).apply = async (_: any, candidate: any) => {
      calls.push(candidate.id);
      if (candidate.id !== '9999') throw new Error('temporary provider failure');
      return 'consolidated';
    };
    const input = { backend: 'operational', scope: { type: 'project', id: 'healthy' }, project: { id: 'healthy' } } as any;
    await pipeline.drain(input);
    expect(calls).toHaveLength(100);
    expect(calls).not.toContain('9999');
    setSystemTime(new Date(start.getTime() + 6000));
    const result = await pipeline.drain(input);
    expect(calls[100]).toBe('9999');
    expect(result.consolidated).toBe(1);
  } finally {
    setSystemTime();
    sqlite.close();
  }
});
