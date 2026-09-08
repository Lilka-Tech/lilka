import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HistoryRetentionService } from '@/server/lilka/memories/domain/services/history-retention.service';

it('does not overlap sweeps and waits for maintenance before shutdown', async () => {
  let release!: () => void;
  const pending = new Promise<number>((resolve) => {
    release = () => resolve(0);
  });
  const expireAll = mock(() => pending);
  const recoverExpired = mock(async () => 0);
  const service = new HistoryRetentionService({ expireAll } as any, { recoverExpired } as any);
  const first = service.sweep();
  await service.sweep();
  expect(expireAll).toHaveBeenCalledTimes(1);
  expect(recoverExpired).toHaveBeenCalledTimes(1);
  let stopped = false;
  const shutdown = service.onModuleDestroy().then(() => {
    stopped = true;
  });
  await Promise.resolve();
  expect(stopped).toBe(false);
  release();
  await Promise.all([first, shutdown]);
  expect(stopped).toBe(true);
  await service.sweep();
  expect(expireAll).toHaveBeenCalledTimes(1);
});
