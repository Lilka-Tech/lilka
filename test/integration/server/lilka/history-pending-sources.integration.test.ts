import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { pendingCurationSources } from '@/server/lilka/memories/domain/services/curation-pending-sources';
import { HistorySchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-schema-migration.seed';

it('selects bounded unhandled sources in SQL without cross-scope suppression', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySourceEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const migration = new HistorySchemaMigrationSeed(db);
    await migration.runPostListenBootstrap();
    await migration.runPostListenBootstrap();
    const plan = await db.query(
      `EXPLAIN QUERY PLAN SELECT id FROM curation_batch_entity
      WHERE json_extract(authority, '$.principalId') = ? AND json_extract(authority, '$.target.type') = ?
      AND json_extract(authority, '$.target.id') = ? AND purpose = ? AND state = ?
      ORDER BY createdAt, id LIMIT 1`,
      ['owner', 'user', 'owner', 'memory', 'pending'],
    );
    expect(plan.some((row: { detail: string }) => /USING (?:COVERING )?INDEX IDX_curation_batch_scope_queue/.test(row.detail))).toBe(true);
    expect(plan.some((row: { detail: string }) => row.detail.includes('TEMP B-TREE'))).toBe(false);
    const principalId = randomUUID(),
      deviceId = randomUUID();
    const setting = {
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      enabledAfter: new Date(0),
      policy: HistoryPolicySchema.parse({ enabled: true }),
    } as HistorySettingEntity;
    const rows = await db.getRepository(HistorySourceEntity).save(
      Array.from({ length: 140 }, (_, index) => ({
        principalId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'computer-history' as const,
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(1000 + index),
        localDate: '2026-09-07',
        textPath: 'fixture',
        byteSize: 0,
        state: 'available' as const,
      })),
    );
    const reference = (row: HistorySourceEntity) => ({
      id: row.id,
      hash: row.hash,
      kind: row.kind,
      observedAt: row.observedAt.toISOString(),
      localDate: row.localDate,
    });
    const batches = db.getRepository(CurationBatchEntity);
    await batches.save({
      batchKey: randomUUID(),
      purpose: 'memory',
      state: 'failed',
      authority: { principalId, target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1 },
      sources: rows.slice(0, 20).map(reference),
    });
    await batches.save({
      batchKey: randomUUID(),
      purpose: 'memory',
      state: 'completed',
      authority: { principalId: randomUUID(), target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1 },
      sources: rows.slice(20).map(reference),
    });
    expect((await pendingCurationSources(db, setting, setting, 'memory')).map((row) => row.id)).toEqual(rows.slice(20, 120).map((row) => row.id));
    expect((await pendingCurationSources(db, setting, setting, 'chronicle')).map((row) => row.id)).toEqual(rows.slice(0, 100).map((row) => row.id));
    await db.getRepository(HistorySourceEntity).update(rows[20]!.id, { state: 'unavailable' });
    const memoryAfterLoss = await pendingCurationSources(db, setting, setting, 'memory');
    expect(memoryAfterLoss.map((row) => row.id)).toEqual(rows.slice(21, 121).map((row) => row.id));
    const chroniclesAfterLoss = await pendingCurationSources(db, setting, setting, 'chronicle');
    expect(chroniclesAfterLoss).toHaveLength(100);
    expect(chroniclesAfterLoss.some((row) => row.id === rows[20]!.id)).toBe(false);
    setting.policy.enabled = false;
    expect(await pendingCurationSources(db, setting, setting, 'chronicle')).toEqual([]);
    setting.policy.enabled = true;
    setting.historyEnabledAfter = new Date(Date.now() + 60_000);
    expect(await pendingCurationSources(db, setting, setting, 'memory')).toEqual([]);
    const project = { ...setting, scopeType: 'project', scopeId: randomUUID() } as HistorySettingEntity;
    expect(await pendingCurationSources(db, project, setting, 'chronicle')).toEqual([]);
  } finally {
    await db.destroy();
  }
});
