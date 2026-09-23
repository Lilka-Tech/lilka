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
