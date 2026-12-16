import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

describe('history-retention-pagination', () => {
  it('expires oldest rows across bounded pages, including tied timestamps, without touching another owner', async () => {
    const queries: string[] = [];
    const noop = () => {};
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HistorySourceEntity],
      synchronize: true,
      logging: ['query'],
      logger: {
        logQuery: (query) => {
          queries.push(query);
        },
        logQueryError: noop,
        logQuerySlow: noop,
        logSchemaBuild: noop,
        logMigration: noop,
        log: noop,
      },
    }).initialize();
    try {
      const principalId = randomUUID();
      const foreign = randomUUID();
      const deviceId = randomUUID();
      const now = new Date('2026-09-07T12:00:00Z');
      const repo = db.getRepository(HistorySourceEntity);
      const rows = Array.from({ length: 405 }, (_, index) =>
        repo.create({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
          principalId,
          deviceId,
          sourceKey: String(index),
          kind: 'computer-history',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: now,
          localDate: '2026-09-07',
          textPath: `events/${index}`,
          byteSize: 32 * 1024 ** 2,
          screenshotBytes: 0,
          state: index % 2 ? 'unavailable' : 'available',
        }),
      );
      await repo.save(rows);
      const other = await repo.save({ ...rows[0]!, id: randomUUID(), principalId: foreign, sourceKey: 'foreign' });
      const removed: string[] = [];
      const service = new HistoryService(
        db,
        {} as any,
        {
          remove: async (owner: string, path: string) => {
            expect(owner).toBe(principalId);
            removed.push(path);
          },
        } as any,
      );
      const setting = { principalId, policy: HistoryPolicySchema.parse({ maxBytes: 64 * 1024 ** 2 }) };
      queries.length = 0;
      expect(await (service as any).expirePolicy(setting, now)).toBe(403);
      const pages = queries.filter((query) => query.startsWith('SELECT') && query.includes('LIMIT'));
      expect(pages.length).toBe(4);
      expect(pages.every((query) => query.endsWith('LIMIT 200'))).toBe(true);
      expect(removed).toEqual(rows.slice(0, 403).map((row) => row.textPath));
      expect((await repo.findOneByOrFail({ id: rows[403]!.id })).state).toBe('unavailable');
      expect((await repo.findOneByOrFail({ id: rows[404]!.id })).state).toBe('available');
      expect((await repo.findOneByOrFail({ id: other.id })).byteSize).toBe(32 * 1024 ** 2);
      expect(await (service as any).expirePolicy(setting, now)).toBe(0);
      expect(removed.length).toBe(403);
      let checks = 0;
      expect(
        await (service as any).expirePolicy(setting, now, {
          bytes: 0,
          authorize: async () => {
            checks++;
          },
        }),
      ).toBe(0);
      // Retained rows need no filesystem authorization roundtrip. Actual removals
      // remain individually authorized in the revocation recovery suite.
      expect(checks).toBe(1);
      expect(removed.length).toBe(403);
    } finally {
      await db.destroy();
    }
  });
});

describe('history-retention-recovery', () => {
  it('continues retention for other owners and a queued sweep retries a failed removal', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const owners = [crypto.randomUUID(), crypto.randomUUID()];
      const sources = db.getRepository(HistorySourceEntity);
      for (const principalId of owners) {
        const deviceId = crypto.randomUUID();
        await harness.seedSetting({
          principalId,
          deviceId,
          scopeType: 'user',
          scopeId: principalId,
          policy: HistoryPolicySchema.parse({}),
          rules: [],
          version: 1,
          enabledAfter: new Date(0),
          chroniclesEnabled: false,
        });
        await harness.seedSource({
          principalId,
          deviceId,
          sourceKey: crypto.randomUUID(),
          kind: 'computer-history',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(0),
          localDate: '1970-01-01',
          textPath: `${crypto.randomUUID()}.events.json`,
          byteSize: 10,
          screenshotBytes: 0,
          state: 'available',
        });
      }
      let release!: () => void;
      let started!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const entered = new Promise<void>((resolve) => {
        started = resolve;
      });
      let first = true;
      let active = 0;
      let maximum = 0;
      const removed: string[] = [];
      const service = new HistoryService(
        db,
        {} as any,
        {
          remove: async (owner: string) => {
            active++;
            maximum = Math.max(maximum, active);
            try {
              if (first) {
                first = false;
                started();
                await gate;
                throw new Error('Private path must not escape');
              }
              removed.push(owner);
            } finally {
              active--;
            }
          },
        } as any,
      );
      const firstSweep = service.expireAll();
      const result = firstSweep.then(
        () => null,
        (error) => error as Error,
      );
      await entered;
      const queued = service.expireAll();
      release();
      expect((await result)?.message).toBe('History retention remains partially pending');
      expect(await queued).toBe(1);
      expect(maximum).toBe(1);
      expect(removed.sort()).toEqual([...owners].sort());
      expect(await sources.countBy({ state: 'expired' })).toBe(2);
      expect(await service.expireAll()).toBe(0);
    } finally {
      await harness.close();
    }
  });

  for (const revoke of ['account', 'policy', 'disabled', 'between-artifacts'] as const) {
    it(`stops quota reclamation after ${revoke} revocation`, async () => {
      const workspace = createTempWorkspace('history-reclamation-restart-');
      const options = { type: 'sqlite' as const, database: workspace.path('fixture.db'), entities: [HistorySettingEntity, HistorySourceEntity] };
      let db = await new DataSource({ ...options, synchronize: true }).initialize();
      try {
        const owner = crypto.randomUUID();
        let activeAccountId = owner;
        const settings = db.getRepository(HistorySettingEntity);
        const sources = db.getRepository(HistorySourceEntity);
        const removed: string[] = [];
        let admitted: HistorySettingEntity;
        const service = new HistoryService(
          db,
          { execute: async () => ({ activeAccountId }) } as any,
          {
            remove: async (principal: string, path: string) => {
              expect(principal).toBe(owner);
              removed.push(path);
              if (revoke === 'account' || revoke === 'between-artifacts') activeAccountId = crypto.randomUUID();
              if (revoke === 'policy') await settings.update(admitted.id, { version: admitted.version + 1 });
              if (revoke === 'disabled') await settings.update(admitted.id, { policy: { ...admitted.policy, enabled: false } });
            },
          } as any,
        );
        admitted = await service.configure({ policy: HistoryPolicySchema.parse({ enabled: true }) });
        const rows = [];
        for (let index = 0; index < 2; index++) {
          rows.push(
            await sources.save({
              principalId: owner,
              deviceId: admitted.deviceId,
              sourceKey: String(index),
              kind: 'computer-history',
              policyVersion: admitted.version,
              hash: 'a'.repeat(64),
              observedAt: new Date(Date.now() - 2000 + index),
              localDate: '2026-09-08',
              textPath: `${crypto.randomUUID()}.events.json`,
              byteSize: 10,
              screenshotBytes: revoke === 'between-artifacts' ? 10 : 0,
              screenshotPath: revoke === 'between-artifacts' ? `${crypto.randomUUID()}.image.json` : null,
              state: 'available',
            }),
          );
        }
        await expect((service as any).reclaimCaptureSpace(admitted, 20)).rejects.toThrow('partially pending');
        expect(removed).toEqual([rows[0]!.textPath]);
        // Interrupted multi-file cleanup cannot claim available or fully expired
        // evidence while the screenshot still awaits authorized maintenance.
        expect((await sources.findOneByOrFail({ id: rows[0]!.id })).state).toBe(revoke === 'between-artifacts' ? 'unavailable' : 'expired');
        expect((await sources.findOneByOrFail({ id: rows[1]!.id })).state).toBe('available');
        if (revoke === 'between-artifacts') {
          activeAccountId = owner;
          await db.destroy();
          db = await new DataSource({ ...options, synchronize: false }).initialize();
          const restoredSources = db.getRepository(HistorySourceEntity);
          admitted = await db.getRepository(HistorySettingEntity).findOneByOrFail({ id: admitted.id });
          expect(await restoredSources.findOneByOrFail({ id: rows[0]!.id })).toMatchObject({ state: 'unavailable', byteSize: 0, screenshotBytes: 10 });
          // A fresh connection and service rely exclusively on persisted progress.
          const restarted = new HistoryService(
            db,
            { execute: async () => ({ activeAccountId }) } as any,
            {
              remove: async (principal: string, path: string) => {
                expect(principal).toBe(owner);
                removed.push(path);
              },
            } as any,
          );
          await (restarted as any).reclaimCaptureSpace(admitted, 10);
          expect(removed).toEqual([rows[0]!.textPath, rows[0]!.textPath, rows[0]!.screenshotPath!]);
          expect(await restoredSources.findOneByOrFail({ id: rows[0]!.id })).toMatchObject({
            state: 'expired',
            byteSize: 0,
            screenshotBytes: 0,
            screenshotPath: null,
          });
          expect(await restoredSources.findOneByOrFail({ id: rows[1]!.id })).toMatchObject({ state: 'available', byteSize: 10, screenshotBytes: 10 });
          expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
        }
      } finally {
        if (db.isInitialized) await db.destroy();
        workspace.cleanup();
      }
    });
  }
});
