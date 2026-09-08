import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HistoryDeletionSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-deletion-schema-migration.seed';

it('adds nullable cleanup progress to existing deletion requests without resetting them', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query(`CREATE TABLE history_deletion_entity (id text PRIMARY KEY, principalId text, requestKey text,
      sourceIds text, chronicleIds text, batchIds text, providerOperations text, state text, errorCode text,
      createdAt text, updatedAt text)`);
    await db.query(
      "INSERT INTO history_deletion_entity (id, principalId, requestKey, state, providerOperations) VALUES ('fixture','owner','key','provider-pending','[]')",
    );
    const migration = new HistoryDeletionSchemaMigrationSeed(db);
    await migration.onApplicationBootstrap();
    const [legacy] = await db.query("SELECT state, executionCleanup FROM history_deletion_entity WHERE id = 'fixture'");
    expect(legacy.state).toBe('provider-pending');
    expect(legacy.executionCleanup).toBeNull();
    const progress = JSON.stringify({ version: 1, afterTaskId: 'cursor', state: 'pending', checkpointsPurged: 100, snapshotsPurged: 0 });
    await db.query("UPDATE history_deletion_entity SET executionCleanup = ? WHERE id = 'fixture'", [progress]);
    await migration.onApplicationBootstrap();
    expect((await db.query("SELECT executionCleanup FROM history_deletion_entity WHERE id = 'fixture'"))[0].executionCleanup).toBe(progress);
    expect((await db.query('PRAGMA table_info(history_deletion_entity)')).filter((column: any) => column.name === 'executionCleanup')).toHaveLength(1);
  } finally {
    await db.destroy();
  }
});
