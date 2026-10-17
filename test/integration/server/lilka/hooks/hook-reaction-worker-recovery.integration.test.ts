import { expect, it } from 'bun:test';
import type { ModuleRef } from '@nestjs/core';
import type { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions/hook-reaction-dispatcher';
import { HookReactionWorker } from '@/server/lilka/hooks/application/reactions/hook-reaction-worker';
import { WorkerReactionPublisher } from '@/server/lilka/hooks/application/reactions/worker-reaction.publisher';

for (const failure of ['CLAIM_DB_DOWN', 'COMPLETE_DB_DOWN'])
  it(`publisher contains ${failure}, deduplicates queued work and drains on shutdown`, async () => {
    let calls = 0;
    const publisher = new WorkerReactionPublisher({
      get: () => ({
        handle: async () => {
          calls++;
          throw new Error(failure);
        },
      }),
    } as unknown as ModuleRef);
    await publisher.publish('one');
    await publisher.publish('one');
    await new Promise((resolve) => setImmediate(resolve));
    await publisher.onModuleDestroy();
    expect(calls).toBe(1);
    await expect(publisher.publish('later')).rejects.toThrow('HOOK_REACTION_PUBLISHER_STOPPED');
  });

it('shutdown waits for current bounded maintenance and never schedules another pass', async () => {
  let count = 0;
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const worker = new HookReactionWorker({
    recover: async () => 0,
    maintain: async (limit: number) => {
      expect(limit).toBe(100);
      count++;
      await blocked;
    },
  } as unknown as HookReactionDispatcher);
  await worker.onModuleInit();
  await new Promise((resolve) => setTimeout(resolve, 1050));
  expect(count).toBe(1);
  let ended = false;
  const stopping = worker.onModuleDestroy().then(() => {
    ended = true;
  });
  await Promise.resolve();
  expect(ended).toBe(false);
  release();
  await stopping;
  await new Promise((resolve) => setTimeout(resolve, 1050));
  expect(count).toBe(1);
  expect(await worker.handle('after-shutdown')).toBe(false);
});
