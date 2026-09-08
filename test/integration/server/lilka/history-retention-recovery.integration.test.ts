import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';

it('continues retention for other owners and a queued sweep retries a failed removal', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HistorySettingEntity, HistorySourceEntity],
  }).initialize();
  try {
    const owners = [crypto.randomUUID(), crypto.randomUUID()];
    const sources = db.getRepository(HistorySourceEntity);
    for (const principalId of owners) {
      const deviceId = crypto.randomUUID();
      await db.getRepository(HistorySettingEntity).save({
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
      await sources.save({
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
    await db.destroy();
  }
});

for (const revoke of ['account', 'policy', 'disabled', 'between-artifacts'] as const)
  it(`stops quota reclamation after ${revoke} revocation`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'history-reclamation-restart-'));
    const options = { type: 'sqlite' as const, database: join(directory, 'fixture.db'), entities: [HistorySettingEntity, HistorySourceEntity] };
    let db = await new DataSource({ ...options, synchronize: true }).initialize();
    try {
      const owner = crypto.randomUUID();
      let activeAccountId = owner;
      const settings = db.getRepository(HistorySettingEntity),
        sources = db.getRepository(HistorySourceEntity);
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
      for (let index = 0; index < 2; index++)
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
      await rm(directory, { recursive: true, force: true });
    }
  });
