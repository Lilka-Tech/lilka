import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';

describe('persisted Hook reaction worker', () => {
  it('recovers a claimed dispatch after restart and permits one side effect across competing workers', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'hook-reaction-restart-'));
    const database = join(directory, 'lilka.sqlite');
    const connect = () => new DataSource({ type: 'sqlite', database, synchronize: true, entities: [HookReactionDispatchEntity] }).initialize();
    let db: DataSource | undefined;
    try {
      db = await connect();
      const id = randomUUID();
      const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
      const dispatch = await repository.createUnique({ id, hookExecutionId: randomUUID(), actionId: randomUUID() });
      const pendingId = randomUUID();
      await repository.createUnique({ id: pendingId, hookExecutionId: randomUUID(), actionId: randomUUID() });
      expect(dispatch.status).toBe('pending');
      expect((await repository.claim(id))?.status).toBe('running');
      await repository.retry(id, 'LATE_PUBLISH_FAILURE');
      expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id })).status).toBe('running');
      expect(await repository.ready(1)).toEqual([pendingId]);
      await db.destroy();

      db = await connect();
      const resumedRepository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
      const published: string[] = [];
      const effects: string[] = [];
      const publisher = {
        publish: async (dispatchId: string) => {
          published.push(dispatchId);
        },
      };
      const executor = {
        execute: async () => {
          effects.push('reaction');
        },
      };
      const firstWorker = new HookReactionDispatcher(resumedRepository, publisher, executor);
      const secondWorker = new HookReactionDispatcher(resumedRepository, publisher, executor);
      expect(await firstWorker.recover()).toBe(2);
      expect(published.sort()).toEqual([id, pendingId].sort());
      expect(await Promise.all([firstWorker.work(id), secondWorker.work(id)])).toEqual([true, false]);
      expect(await firstWorker.work(pendingId)).toBe(true);
      expect(effects).toEqual(['reaction', 'reaction']);
      expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id })).toMatchObject({ status: 'completed', attempt: 2 });
      expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: pendingId })).toMatchObject({ status: 'completed', attempt: 1 });
    } finally {
      if (db?.isInitialized) await db.destroy();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

it('bounds startup and later pages to 100 without resetting a live periodic claim', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'hook-reaction-bounded-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: join(directory, 'lilka.sqlite'),
    synchronize: true,
    entities: [HookReactionDispatchEntity],
  }).initialize();
  try {
    const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const ids: string[] = [];
    for (let i = 0; i < 205; i++) {
      const id = randomUUID();
      ids.push(id);
      await repository.createUnique({ id, hookExecutionId: randomUUID(), actionId: randomUUID() });
    }
    const previouslyRunning = ids[0]!;
    await repository.claim(previouslyRunning);
    const published: string[] = [];
    const effects = new Set<string>();
    const dispatcher = new HookReactionDispatcher(
      repository,
      {
        publish: async (id) => {
          published.push(id);
        },
      },
      {
        execute: async (dispatch) => {
          expect(effects.has(dispatch.id)).toBe(false);
          effects.add(dispatch.id);
        },
      },
    );
    expect(await dispatcher.recover()).toBe(100);
    expect(published).toHaveLength(100);
    const live = published[0]!;
    await repository.claim(live);
    const first = published.splice(0);
    for (const id of first.filter((id) => id !== live)) await dispatcher.work(id);
    expect(await dispatcher.maintain()).toBe(100);
    expect(published).not.toContain(live);
    for (const id of published.splice(0)) await dispatcher.work(id);
    expect(await dispatcher.maintain()).toBe(5);
    for (const id of published.splice(0)) await dispatcher.work(id);
    expect(effects.size).toBe(204);
    expect(await repository.ready(100)).toEqual([]);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: live })).status).toBe('running');
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: previouslyRunning })).attempt).toBeGreaterThanOrEqual(1);
  } finally {
    await db.destroy();
    rmSync(directory, { recursive: true, force: true });
  }
});
