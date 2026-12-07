import { expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const command = promisify(execFile);

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { isSqliteFull } from '@/server/lilka/messages/domain/services/full-persistence-recovery';
import { runSerializedTransaction, sqliteWriteQueueSnapshot } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createPrivateDiskPressure } from '../../fixtures/disk-pressure/index.mjs';
import { createHarnessEnvironment } from '../../runner/environment.mjs';

test('controlled real HFS FULL captures transaction state, independent visibility and actual checkpoint', async () => {
  if (process.platform !== 'darwin') throw Error('MACOS_REQUIRED');
  const environment = await createHarnessEnvironment(),
    pressure = await createPrivateDiskPressure({ environment, imageMiB: 32 });
  let db: DataSource | undefined;
  const sqlBoundaries: Array<{ sql: string }> = [];
  const report: Record<string, unknown> = { scenario: 'real-HFS-FULL-transaction-state', realProvider: false, appLaunched: false, sqlBoundaries },
    save = () => writeFile(join(environment.paths.artifacts, 'sqlite-physical-transaction-state.json'), JSON.stringify(report, null, 2));
  try {
    db = await new DataSource({
      type: 'sqlite',
      database: environment.env.LILKA_DATABASE_PATH,
      entities: [],
      logging: ['query'],
      logger: {
        logQuery(query) {
          if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/.test(query) && sqlBoundaries.length < 128) sqlBoundaries.push({ sql: query.slice(0, 80) });
        },
        logQueryError() {},
        logQuerySlow() {},
        logSchemaBuild() {},
        logMigration() {},
        log() {},
      },
    }).initialize();
    const database = db;
    await db.query('PRAGMA journal_mode=WAL');
    await db.query('PRAGMA wal_autocheckpoint=0');
    await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO proof VALUES(?,?)', ['before', 'CONFIRMED_PREFIX']);
    const status = (await db.query('PRAGMA wal_checkpoint(TRUNCATE)'))[0];
    expect(status?.busy).toBe(0);
    report.beforeCheckpoint = status;
    const runner = db.createQueryRunner(),
      state = () => ({ active: runner.isTransactionActive, depth: Reflect.get(runner, 'transactionDepth'), queue: sqliteWriteQueueSnapshot(database) });
    report.before = state();
    const held = await pressure.fill({ leaveFreeBytes: 1048576 });
    report.pressure = held.proof;
    const errors = [];
    for (let index = 0; index < 3; index++) {
      let failure: unknown;
      try {
        await runSerializedTransaction(database, async (manager) => {
          await manager.query('INSERT INTO proof VALUES(?,?)', [`rejected-${index}`, 'UNCOMMITTED_'.repeat(180000)]);
        });
      } catch (error) {
        failure = error;
      }
      errors.push({
        code: failure && typeof failure === 'object' && 'code' in failure ? failure.code : null,
        message: failure instanceof Error ? failure.message : String(failure),
        state: state(),
      });
      report.failures = errors;
      await save();
      if (!isSqliteFull(failure)) break;
    }
    report.failures = errors;
    report.release = await held.release();
    await runSerializedTransaction(database, async (manager) => {
      await manager.query('INSERT INTO proof VALUES(?,?)', ['after', 'RECOVERY_COMMITTED']);
    });
    report.after = state();
    report.local = await db.query('SELECT id FROM proof ORDER BY id');
    const external = await command('/usr/bin/sqlite3', [
      '-readonly',
      environment.env.LILKA_DATABASE_PATH,
      "SELECT json_group_array(json_object('id',id)) FROM (SELECT id FROM proof ORDER BY id)",
    ]);
    report.independent = JSON.parse(external.stdout);
    try {
      report.finalCheckpoint = await db.query('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (error) {
      report.checkpointFailure = error instanceof Error ? error.message : String(error);
    }
    await save();
    console.log(JSON.stringify({ artifact: join(environment.paths.artifacts, 'sqlite-physical-transaction-state.json'), ...report }));
    expect(errors).toHaveLength(3);
    for (const failure of errors) {
      expect(failure.code).toBe('SQLITE_FULL');
      expect(failure.state.active).toBe(false);
      expect(failure.state.depth).toBe(0);
    }
    expect(state()).toMatchObject({ active: false, depth: 0 });
    expect(report.finalCheckpoint).toEqual([{ busy: 0, log: 0, checkpointed: 0 }]);
    expect(report.independent).toEqual(report.local);
    expect(report.local).toEqual([{ id: 'after' }, { id: 'before' }]);
    expect(report.checkpointFailure).toBeUndefined();
  } catch (error) {
    report.failure = error instanceof Error ? error.message : String(error);
    await save();
    console.log(JSON.stringify({ artifact: join(environment.paths.artifacts, 'sqlite-physical-transaction-state.json') }));
    throw error;
  } finally {
    await pressure.release();
    await db?.destroy();
    await pressure.close({ exitConfirmedProof: { runId: environment.runId, remainingOwned: 0, scope: 'no-app-or-model-ever-launched' } });
    await environment.cleanup({ preserveArtifacts: true });
  }
}, 90000);
