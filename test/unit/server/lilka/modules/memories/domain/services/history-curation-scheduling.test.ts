import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('coalesces overlapping automatic ticks without consuming sources or advancing another scope', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const scopes: (string | undefined)[] = [];
  const updates: string[] = [];
  let collections = 0;
  let selections = 0;
  const query = {
    where: () => query,
    andWhere: () => query,
    orderBy: () => query,
    addOrderBy: () => query,
    take: (limit: number) => {
      expect(limit).toBe(100);
      return query;
    },
    getMany: async () => {
      selections++;
      return [];
    },
  };
  const service = new HistoryCurationService(
    {
      getRepository: () => ({
        createQueryBuilder: () => query,
        update: async (id: string) => {
          updates.push(id);
        },
      }),
    } as any,
    {
      setting: async (scope?: string) => {
        scopes.push(scope);
        return { id: scope ?? 'personal', policy: { enabled: false }, chroniclesEnabled: false };
      },
      expire: async () => {},
    } as any,
    { recoverExpired: async () => {} } as any,
    {} as any,
    {
      collect: async () => {
        collections++;
        await gate;
      },
    } as any,
  );
  const first = service.run();
  await service.runScheduled('project');
  await service.runScheduled();
  await expect(service.run()).rejects.toThrow('already running');
  expect(scopes).toEqual([undefined]);
  expect(updates).toEqual([]);
  expect(selections).toBe(0);
  release();
  await first;
  expect(collections).toBe(1);
  await service.runScheduled('project');
  expect(collections).toBe(2);
  expect(updates).toEqual(['personal', 'project']);
  expect(selections).toBe(1);
  await service.onModuleDestroy();
  await service.runScheduled();
  expect(collections).toBe(2);
});

it('does not swallow operational errors and releases the worker for the next tick', async () => {
  let attempts = 0;
  const service = new HistoryCurationService(
    {} as any,
    {
      setting: async () => {
        attempts++;
        throw new Error('database unavailable');
      },
    } as any,
    {} as any,
    {} as any,
    {} as any,
  );
  await expect(service.runScheduled()).rejects.toThrow('database unavailable');
  await expect(service.runScheduled()).rejects.toThrow('database unavailable');
  expect(attempts).toBe(2);
});
