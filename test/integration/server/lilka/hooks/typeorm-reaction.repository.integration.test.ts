import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';

describe('TypeORM durable Hook reactions', () => {
  let db: DataSource;
  let repository: TypeOrmReactionRepository;
  let published: string[];
  let effects: string[];
  const input = () => ({ id: randomUUID(), hookExecutionId: randomUUID(), actionId: randomUUID() });
  const dispatcher = (
    publish = async (id: string) => {
      published.push(id);
    },
  ) =>
    new HookReactionDispatcher(
      repository,
      { publish },
      {
        execute: async (row) => {
          effects.push(row.id);
        },
      },
    );
  beforeEach(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [HookReactionDispatchEntity] }).initialize();
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    published = [];
    effects = [];
  });
  afterEach(async () => {
    if (db.isInitialized) await db.destroy();
  });
  it('persists the dispatch before publishing', async () => {
    const value = input();
    const d = dispatcher(async (id) => {
      expect(await db.getRepository(HookReactionDispatchEntity).findOneBy({ id })).not.toBeNull();
      published.push(id);
    });
    await d.enqueue(value);
    expect(published).toEqual([value.id]);
  });
  it('deduplicates one Hook execution and Action identity', async () => {
    const first = input();
    await dispatcher().enqueue(first);
    const duplicate = await dispatcher().enqueue({ ...first, id: randomUUID() });
    expect(duplicate.id).toBe(first.id);
    expect(await db.getRepository(HookReactionDispatchEntity).count()).toBe(1);
  });
  it('allows one of two workers to claim atomically', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    const workerA = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const workerB = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const claims = await Promise.all([workerA.claim(value.id), workerB.claim(value.id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
  });
  it('executes one side effect when two workers race', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    const a = dispatcher();
    const b = dispatcher();
    expect((await Promise.all([a.work(value.id), b.work(value.id)])).filter(Boolean)).toHaveLength(1);
    expect(effects).toEqual([value.id]);
  });
  it('records the first publication failure as retry', async () => {
    const value = input();
    await dispatcher(async () => {
      throw new Error('down');
    }).enqueue(value);
    expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).toMatchObject({
      status: 'retry',
      failureCode: 'HOOK_REACTION_PUBLISH_FAILED',
    });
  });
  it('claims a persisted retry after publication recovers', async () => {
    const value = input();
    await dispatcher(async () => {
      throw new Error('down');
    }).enqueue(value);
    expect(await dispatcher().work(value.id)).toBe(true);
    expect(effects).toEqual([value.id]);
  });
  it('recovers a running dispatch after repository restart', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await repository.claim(value.id);
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    expect(await dispatcher().recover()).toBe(1);
    expect(published.at(-1)).toBe(value.id);
  });
  it('increments attempts across restart recovery', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await repository.claim(value.id);
    await repository.recoverRunning(new Date(Date.now() + 1));
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    await dispatcher().work(value.id);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).attempt).toBe(2);
  });
  it('terminalizes successful execution', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await dispatcher().work(value.id);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).status).toBe('completed');
  });
  it('terminalizes failed execution with a stable outcome', async () => {
    const value = input();
    const d = new HookReactionDispatcher(
      repository,
      { publish: async () => {} },
      {
        execute: async () => {
          throw new Error('REACTION_FAILED');
        },
      },
    );
    await d.enqueue(value);
    await d.work(value.id);
    expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).toMatchObject({
      status: 'failed',
      failureCode: 'REACTION_FAILED',
    });
  });
});
