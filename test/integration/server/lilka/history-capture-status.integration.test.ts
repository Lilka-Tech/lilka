import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HISTORY_CAPTURE_STATUS_TABLE, listHistoryCaptureStatuses } from '@/server/lilka/memories/domain/services/history-capture-status';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';

it('authenticates content-free capture diagnostics and deduplicates without changing source sequences', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [HistorySettingEntity], synchronize: true }).initialize();
  try {
    await db.query(HISTORY_CAPTURE_STATUS_TABLE);
    const principal = randomUUID(),
      other = randomUUID(),
      deviceId = randomUUID();
    let active = principal;
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeId: principal,
      scopeType: 'user',
      deviceId,
      version: 1,
      policy: HistoryPolicySchema.parse({ enabled: true }),
      rules: [],
      enabledAfter: new Date(),
    });
    const history = new HistoryService(db, {} as any, {} as any);
    history.principal = async () => active;
    const controller = new HistoryCaptureController(history, { token: 'a'.repeat(64) } as any);
    const event = { id: randomUUID(), deviceId, sessionId: randomUUID(), policyVersion: 1, observedAt: new Date().toISOString(), state: 'unavailable' };
    await expect(controller.status('wrong', event)).rejects.toThrow();
    await expect(controller.status('a'.repeat(64), event, 'https://example.com')).rejects.toThrow();
    await expect(controller.status('a'.repeat(64), { ...event, title: 'Private window' })).rejects.toThrow();
    expect(await controller.status('a'.repeat(64), event)).toEqual({ id: event.id });
    expect(await controller.status('a'.repeat(64), event)).toEqual({ id: event.id });
    await expect(history.captureStatus({ ...event, state: 'capturing' })).rejects.toThrow('identity conflict');
    await expect(history.captureStatus({ ...event, id: randomUUID(), deviceId: randomUUID() })).rejects.toThrow('authorization');
    await expect(history.captureStatus({ ...event, id: randomUUID(), policyVersion: 2 })).rejects.toThrow('authorization');
    active = other;
    await expect(history.captureStatus(event)).rejects.toThrow('authorization');
    active = principal;
    await db.getRepository(HistorySettingEntity).update(setting.id, { policy: HistoryPolicySchema.parse({ enabled: false }) });
    await expect(history.captureStatus(event)).rejects.toThrow('authorization');
    const rows = await db.query('SELECT * FROM history_capture_status');
    expect(rows).toHaveLength(1);
    expect(rows[0].principalId).toBe(principal);
    expect(rows[0].state).toBe('unavailable');
    expect(await db.query("SELECT name FROM sqlite_master WHERE name='history_source_entity' OR name='history_capture_coverage'")).toEqual([]);
  } finally {
    await db.destroy();
  }
});

it('expires diagnostics on disabled profiles using receipt time and preserves other owners', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity],
    synchronize: true,
  }).initialize();
  try {
    await db.query(HISTORY_CAPTURE_STATUS_TABLE);
    const principal = randomUUID(),
      other = randomUUID(),
      deviceId = randomUUID();
    await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeId: principal,
      scopeType: 'user',
      deviceId,
      version: 1,
      policy: HistoryPolicySchema.parse({ enabled: false, textDays: 30 }),
      rules: [],
      enabledAfter: new Date(),
    });
    for (const [owner, received] of [
      [principal, '2026-08-01 00:00:00'],
      [principal, '2026-09-07 00:00:00'],
      [other, '2026-08-01 00:00:00'],
    ]) {
      await db.query('INSERT INTO history_capture_status VALUES(?,?,?,?,?,?,?,?)', [
        owner,
        randomUUID(),
        deviceId,
        randomUUID(),
        1,
        '2099-01-01T00:00:00.000Z',
        'unavailable',
        received,
      ]);
    }
    const service = new HistoryService(db, {} as any, {} as any);
    service.principal = async () => principal;
    expect(await service.expire(new Date('2026-09-08T00:00:00Z'))).toBe(0);
    const rows = await db.query('SELECT principalId,receivedAt FROM history_capture_status ORDER BY receivedAt');
    expect(rows).toHaveLength(2);
    expect(rows[0].principalId).toBe(other);
    expect(rows[1].principalId).toBe(principal);
    expect(rows[1].receivedAt).toBe('2026-09-07 00:00:00');
    expect(await listHistoryCaptureStatuses(db.manager, randomUUID())).toEqual([]);
    expect(await listHistoryCaptureStatuses(db.manager, principal)).toHaveLength(1);
    for (let i = 0; i < 22; i++)
      await db.query('INSERT INTO history_capture_status VALUES(?,?,?,?,?,?,?,?)', [
        principal,
        randomUUID(),
        deviceId,
        randomUUID(),
        1,
        '2026-09-08T00:00:00.000Z',
        'paused',
        '2026-09-08 00:00:00',
      ]);
    const recent = await listHistoryCaptureStatuses(db.manager, principal);
    expect(recent).toHaveLength(20);
    expect(recent.every((row) => row.state === 'paused')).toBe(true);
    expect(recent.map((row) => row.id)).toEqual(
      recent
        .map((row) => row.id)
        .sort()
        .reverse(),
    );
    expect(recent.every((row) => !('principalId' in row))).toBe(true);
  } finally {
    await db.destroy();
  }
});
