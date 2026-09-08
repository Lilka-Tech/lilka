import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryStorageInputSchema, HistoryStorageUsageSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';

it('binds physical usage to current owner and distinguishes unavailable from zero', async () => {
  const owner = crypto.randomUUID();
  let principal = owner,
    fail = false,
    swap = false;
  const service = new HistoryService(
    {} as any,
    {} as any,
    {
      inventory: async (id: string, authorize: () => Promise<void>) => {
        expect(id).toBe(owner);
        if (swap) principal = crypto.randomUUID();
        await authorize();
        if (fail) throw new Error('private/path/should/not/leak');
        return { bytes: 0, files: 0, observedAt: new Date().toISOString() };
      },
    } as any,
  );
  service.principal = async () => principal;
  expect(HistoryStorageUsageSchema.parse(await service.storageUsage())).toMatchObject({ state: 'measured', bytes: 0, atomic: false });
  fail = true;
  expect(await service.storageUsage()).toEqual({ state: 'unavailable' });
  swap = true;
  await expect(service.storageUsage()).rejects.toThrow('account changed');
  expect(HistoryStorageInputSchema.safeParse({ principalId: owner }).success).toBe(false);
});

it('coalesces concurrent measurements but starts a fresh scan after completion', async () => {
  const owner = crypto.randomUUID();
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const service = new HistoryService(
    {} as any,
    {} as any,
    {
      inventory: async () => {
        calls++;
        await gate;
        return { bytes: calls, files: 1, observedAt: new Date().toISOString() };
      },
    } as any,
  );
  service.principal = async () => owner;
  const first = service.storageUsage(),
    second = service.storageUsage();
  await Promise.resolve();
  expect(calls).toBe(1);
  release();
  const results = await Promise.all([first, second]);
  expect(results[0]).toEqual(results[1]);
  expect(await service.storageUsage()).toMatchObject({ state: 'measured', bytes: 2 });
  expect(calls).toBe(2);
});

it('releases a failed shared measurement and reauthorizes each waiting caller', async () => {
  const owner = crypto.randomUUID();
  let principal = owner;
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const service = new HistoryService(
    {} as any,
    {} as any,
    {
      inventory: async () => {
        calls++;
        if (calls === 1) {
          await gate;
          throw new Error('synthetic filesystem failure');
        }
        return { bytes: 12, files: 1, observedAt: new Date().toISOString() };
      },
    } as any,
  );
  service.principal = async () => principal;
  const first = service.storageUsage(),
    second = service.storageUsage();
  const settled = Promise.allSettled([first, second]);
  await Promise.resolve();
  expect(calls).toBe(1);
  principal = crypto.randomUUID();
  release();
  const results = await settled;
  expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
  principal = owner;
  expect(await service.storageUsage()).toMatchObject({ state: 'measured', bytes: 12 });
  expect(calls).toBe(2);
});
