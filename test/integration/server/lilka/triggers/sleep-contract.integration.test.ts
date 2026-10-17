import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { NodeCronScheduleAdapter } from '@/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter';
import { buildOneShotCronFromDelay } from '@/server/lilka/tools/outbound/tools/lilka/schedule.tools';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { TriggerScheduledAtMigrationSeed } from '@/server/lilka/triggers/outbound/seed/trigger-scheduled-at-migration.seed';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const log = { info() {}, debug() {}, warn() {}, error() {} } as any;
let db: DataSource;
let repository: TriggerRepository;
beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [TriggerEntity], synchronize: true }).initialize();
  repository = new TriggerRepository(log, db.getRepository(TriggerEntity));
});
afterAll(async () => {
  await db?.destroy();
});
const seed = () =>
  repository.create({ projectId: 'project-A', type: TriggerType.CRON, agentId: 'agent-A', cronExpression: '* * * * *', isActive: true, runOnce: true });

describe('durable one-shot contract', () => {
  it('retains the precise 0.1-minute instant and rejects timing limits', () => {
    const now = Date.now();
    const result = buildOneShotCronFromDelay(0.1, 'UTC');
    expect(Date.parse(result.scheduledAt) - now).toBeGreaterThanOrEqual(6000);
    expect(Date.parse(result.scheduledAt) - now).toBeLessThan(6100);
    expect(result.cronExpression.split(' ')).toHaveLength(6);
    for (const delay of [0, -1, Infinity, NaN, 525601]) expect(() => buildOneShotCronFromDelay(delay, 'UTC')).toThrow();
    expect(() => buildOneShotCronFromDelay(1, 'Invalid/Zone')).toThrow();
    expect(buildOneShotCronFromDelay(525600, 'America/Sao_Paulo').scheduledAt).toBeTruthy();
  });
  it('preserves a short sleep across midnight with a 0–23 hour cron projection', () => {
    const original = Date.now;
    try {
      Date.now = () => Date.parse('2026-10-17T23:59:58.000Z');
      const result = buildOneShotCronFromDelay(.1, 'UTC');
      expect(result.scheduledAt).toBe('2026-10-18T00:00:04.000Z');
      expect(result.cronExpression).toBe('04 00 00 18 10 *');
    } finally { Date.now = original; }
  });
  it('uses the absolute instant across New York spring-forward and fall-back boundaries', () => {
    const original = Date.now;
    try {
      for (const [now, expected, hour] of [
        ['2026-03-08T06:59:58.000Z', '2026-03-08T07:00:04.000Z', '03'],
        ['2026-11-01T05:59:58.000Z', '2026-11-01T06:00:04.000Z', '01'],
      ]) {
        Date.now = () => Date.parse(now!);
        const result = buildOneShotCronFromDelay(.1, 'America/New_York');
        expect(result.scheduledAt).toBe(expected);
        expect(result.cronExpression.split(' ')[2]).toBe(hour);
        expect(result.timezone).toBe('America/New_York');
      }
    } finally { Date.now = original; }
  });
  it('runs a real timer only after the persisted absolute instant', async () => {
    const scheduler = new NodeCronScheduleAdapter(log);
    const instant = Date.now() + 65;
    let count = 0;
    try {
      await new Promise<void>((resolve) => {
        scheduler.schedule('precise', { cronExpression: '* * * * *', scheduledAt: new Date(instant).toISOString() }, () => {
          expect(Date.now()).toBeGreaterThanOrEqual(instant);
          count++;
          resolve();
        });
      });
      await Bun.sleep(25);
      expect(count).toBe(1);
    } finally {
      scheduler.unscheduleAll();
    }
  });
  it('cancels before firing and reconstructs an overdue active schedule on restart', async () => {
    const row = await seed();
    row.scheduledAt = new Date(Date.now() + 30).toISOString();
    await db.getRepository(TriggerEntity).save(row);
    const first = new NodeCronScheduleAdapter(log);
    let count = 0;
    first.schedule(row.id, { cronExpression: row.cronExpression!, scheduledAt: row.scheduledAt }, () => {
      count++;
    });
    first.unscheduleAll();
    await Bun.sleep(45);
    expect(count).toBe(0);
    const restored = (await repository.findRunnableById(row.id))!;
    const second = new NodeCronScheduleAdapter(log);
    try {
      await new Promise<void>((resolve) =>
        second.schedule(restored.id, { cronExpression: restored.cronExpression!, scheduledAt: restored.scheduledAt! }, () => {
          count++;
          resolve();
        }),
      );
      expect(count).toBe(1);
    } finally {
      second.unscheduleAll();
    }
  });
  it('atomically claims once, records an attempt and leaves cancelled rows unclaimed', async () => {
    const row = await seed();
    const claims = await Promise.all([repository.claimOneShot('project-A', row.id), repository.claimOneShot('project-A', row.id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repository.findByProjectAndId('project-A', row.id)).toMatchObject({ isActive: false, oneShotClaimedAt: expect.any(String) });
    expect(await repository.claimOneShot('project-A', row.id)).toBe(false);
    const cancelled = await seed();
    await repository.update({ id: cancelled.id, projectId: 'project-A', isActive: false });
    expect(await repository.claimOneShot('project-A', cancelled.id)).toBe(false);
  });
  it('rejects invalid merged configuration without persistence or notification', async () => {
    const row = await seed();
    let notifications = 0;
    const useCase = new UpdateTriggerUseCase(log, repository, { notifyUpdated: () => notifications++ } as any, { assertTargets: async () => {} } as any);
    for (const patch of [{ agentId: null }, { cronExpression: null }, { cronExpression: 'bad' }, { timezone: 'Invalid/Zone' }]) {
      await expect(useCase.execute({ id: row.id, projectId: 'project-A', ...patch })).rejects.toThrow();
    }
    expect(notifications).toBe(0);
    expect(await repository.findByProjectAndId('project-A', row.id)).toMatchObject({ agentId: 'agent-A', cronExpression: '* * * * *', isActive: true });
    await useCase.execute({ id: row.id, projectId: 'project-A', type: TriggerType.IDLE, idleDuration: '2m' });
    expect(await repository.findByProjectAndId('project-A', row.id)).toMatchObject({
      type: 'idle',
      cronExpression: null,
      scheduledAt: null,
      idleDuration: '2m',
    });
  });
  it('dispatches only one resume through the real use case under concurrent callbacks and restart', async () => {
    const row = await seed();
    await repository.update({ projectId: 'project-A', id: row.id, conversationId: 'conversation-A' });
    let resumes = 0;
    const create = () =>
      new FireCronTriggerUseCase(
        log,
        repository,
        {} as any,
        {
          start: async () => {
            resumes++;
            await Bun.sleep(5);
            return [{ runId: 'run' }, null];
          },
        } as any,
        {} as any,
        { get: () => ({ execute: async (projectId: string, id: string) => repository.update({ projectId, id, isActive: false }) }) } as any,
        { assertRunnable: async () => {} } as any,
      );
    const first = create();
    await Promise.all([
      first.handle({ subscriberId: row.id, cronExpression: '* * * * *' }),
      first.handle({ subscriberId: row.id, cronExpression: '* * * * *' }),
    ]);
    await create().handle({ subscriberId: row.id, cronExpression: '* * * * *' });
    expect(resumes).toBe(1);
    expect(await repository.findByProjectAndId('project-A', row.id)).toMatchObject({ isActive: false, oneShotClaimedAt: expect.any(String) });
  });
  it('does not resurrect a claimed row through a concurrent edit or explicit reactivation', async () => {
    const row = await seed();
    await Promise.all([repository.update({ projectId: 'project-A', id: row.id, name: 'Edited' }), repository.claimOneShot('project-A', row.id)]);
    expect(await repository.findByProjectAndId('project-A', row.id)).toMatchObject({ name: 'Edited', isActive: false, oneShotClaimedAt: expect.any(String) });
    await expect(repository.update({ projectId: 'project-A', id: row.id, isActive: true })).rejects.toThrow('cannot be reactivated');
    expect(await repository.claimOneShot('project-A', row.id)).toBe(false);
  });
  it('serializes opposing target removals and rejects the patch that would remove the final target', async () => {
    const row = await seed();
    await repository.update({ projectId: 'project-A', id: row.id, agencyId: 'agency-A' });
    const useCase = new UpdateTriggerUseCase(log, repository, { notifyUpdated() {} } as any, { assertTargets: async () => {} } as any);
    const results = await Promise.allSettled([
      useCase.execute({ projectId: 'project-A', id: row.id, agentId: null }),
      useCase.execute({ projectId: 'project-A', id: row.id, agencyId: null }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const saved = (await repository.findByProjectAndId('project-A', row.id))!;
    expect(Boolean(saved.agentId || saved.agencyId)).toBe(true);
  });
  it('upgrades a legacy database idempotently without changing its rows', async () => {
    const legacy = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await legacy.query('CREATE TABLE trigger_entity (id varchar, cronExpression varchar)');
      await legacy.query("INSERT INTO trigger_entity VALUES ('old', '0 9 * * *')");
      const migration = new TriggerScheduledAtMigrationSeed(legacy);
      await migration.onModuleInit();
      await migration.onModuleInit();
      expect(await legacy.query('SELECT * FROM trigger_entity')).toEqual([
        { id: 'old', cronExpression: '0 9 * * *', scheduledAt: null, oneShotClaimedAt: null },
      ]);
    } finally {
      await legacy.destroy();
    }
  });
});
