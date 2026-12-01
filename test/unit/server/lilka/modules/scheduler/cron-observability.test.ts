import { expect, test } from 'bun:test';
import { NodeCronScheduleAdapter } from '@/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter';

test('reports the real engine next occurrence and removes it after pause', () => {
  const adapter = new NodeCronScheduleAdapter({ info() {}, debug() {}, error() {} } as never);
  expect(adapter.nextFireAt('qa')).toBeNull();
  try {
    expect(adapter.schedule('qa', { cronExpression: '* * * * *', timezone: 'America/Sao_Paulo' }, () => {})).toBe(true);
    const next = adapter.nextFireAt('qa');
    expect(next).not.toBeNull();
    expect(Date.parse(next!)).toBeGreaterThan(Date.now());
    expect(Date.parse(next!) - Date.now()).toBeLessThanOrEqual(60_000);
    adapter.unschedule('qa');
    expect(adapter.nextFireAt('qa')).toBeNull();
  } finally {
    adapter.unscheduleAll();
  }
});

test('keeps wall-clock scheduling across spring gap and autumn offset changes', async () => {
  const { nextCronOccurrence } = await import('@/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter');
  expect(nextCronOccurrence('0 23 13 * FRI', 'America/Los_Angeles', new Date('2026-01-01T00:00:00Z')).toISOString()).toBe('2026-02-14T07:00:00.000Z');
  expect(nextCronOccurrence('0 9 13 * 7', 'UTC', new Date('2026-01-01T00:00:00Z')).toISOString()).toBe('2026-09-13T09:00:00.000Z');
  expect(nextCronOccurrence('0 9 * JAN-MAR MON-FRI', 'UTC', new Date('2026-01-02T10:00:00Z')).toISOString()).toBe('2026-01-05T09:00:00.000Z');
  expect(nextCronOccurrence('0 9 13 * 5', 'UTC', new Date('2026-01-01T00:00:00Z')).toISOString()).toBe('2026-02-13T09:00:00.000Z');
  expect(nextCronOccurrence('30 2 * * *', 'America/New_York', new Date('2026-03-07T07:31:00Z')).toISOString()).toBe('2026-03-08T07:30:00.000Z');
  expect(nextCronOccurrence('30 2 * * *', 'America/New_York', new Date('2026-03-08T07:31:00Z')).toISOString()).toBe('2026-03-09T06:30:00.000Z');
  expect(nextCronOccurrence('30 2 * * *', 'America/New_York', new Date('2026-11-01T04:00:00Z')).toISOString()).toBe('2026-11-01T07:30:00.000Z');
  expect(nextCronOccurrence('30 1 * * *', 'America/New_York', new Date('2026-11-01T05:31:00Z')).toISOString()).toBe('2026-11-02T06:30:00.000Z');
});
test('real recurring timer can pause itself without another dispatch', async () => {
  const adapter = new NodeCronScheduleAdapter({ info() {}, debug() {}, error() {} } as never);
  let count = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Cron did not fire')), 2500);
      adapter.schedule('tick', { cronExpression: '* * * * * *', timezone: 'UTC' }, () => {
        count++;
        adapter.unschedule('tick');
        clearTimeout(timeout);
        resolve();
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(count).toBe(1);
    expect(adapter.nextFireAt('tick')).toBeNull();
  } finally {
    adapter.unscheduleAll();
  }
});
