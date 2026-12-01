import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistoryCaptureCoverageEntity } from '@/server/lilka/memories/domain/entities/history-capture-coverage.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { listHistoryDeliveryGaps, receiveHistorySequence, recordHistorySequence } from '@/server/lilka/memories/domain/services/history-sequence-coverage';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('tracks compact delivery gaps and closes them for late arrivals without crossing users or sessions', async () => {
  let coverage = receiveHistorySequence({ lastSequence: -1, missing: [] }, 4);
  expect(coverage.missing).toEqual([[0, 3]]);
  coverage = receiveHistorySequence(coverage, 2);
  expect(coverage.missing).toEqual([
    [0, 1],
    [3, 3],
  ]);
  expect(receiveHistorySequence(coverage, 2)).toEqual(coverage);
  for (const sequence of [3, 0, 1]) coverage = receiveHistorySequence(coverage, sequence);
  expect(coverage).toEqual({ lastSequence: 4, missing: [] });
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistoryCaptureCoverageEntity, HistorySourceEntity],
    synchronize: true,
  }).initialize();
  try {
    const principal = randomUUID(),
      device = randomUUID(),
      session = randomUUID();
    const record = (owner: string, seq: number) => runSerializedTransaction(db, (manager) => recordHistorySequence(manager, owner, device, session, seq));
    await record(principal, 0);
    await record(principal, 3);
    const other = randomUUID();
    await record(other, 0);
    expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [principal]))[0].missing).toBe('[[1,2]]');
    expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [other]))[0].missing).toBe('[]');
    expect((await listHistoryDeliveryGaps(db.manager, principal))[0]?.missingCount).toBe(2);
    expect(await listHistoryDeliveryGaps(db.manager, other)).toEqual([]);
    await record(principal, 2);
    await record(principal, 1);
    expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [principal]))[0].missing).toBe('[]');
    expect(await db.query('SELECT sessionId FROM history_capture_coverage')).toHaveLength(2);
    expect(await listHistoryDeliveryGaps(db.manager, principal)).toEqual([]);
  } finally {
    await db.destroy();
  }
});
