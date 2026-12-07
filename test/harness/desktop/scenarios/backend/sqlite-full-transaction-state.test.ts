import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { isSqliteFull } from '@/server/lilka/messages/domain/services/full-persistence-recovery';
import {
  runSerializedManagerTransaction,
  runSerializedRepositoryWrite,
  runSerializedTransaction,
  sqliteTransactionSnapshot,
  sqliteWriteQueueSnapshot,
} from '@/server/shared/helpers/sqlite-write-coordinator.helper';

test('diagnostic actual FULL inside serialized transaction records driver state and independent-reader visibility', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const filename = join(process.env.LILKA_DATA_DIR, `transaction-full-${randomUUID()}.sqlite`),
    db = await new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
  try {
    await db.query('PRAGMA journal_mode=WAL');
    await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO proof VALUES(?,?)', ['before', 'CONFIRMED']);
    const [{ page_count: pages }] = await db.query('PRAGMA page_count');
    await db.query(`PRAGMA max_page_count=${Number(pages)}`);
    let failure: unknown;
    try {
      await runSerializedTransaction(db, async (manager) => {
        await manager.query('INSERT INTO proof VALUES(?,?)', ['rejected', 'UNCOMMITTED'.repeat(100000)]);
      });
    } catch (error) {
      failure = error;
    }
    expect(isSqliteFull(failure)).toBe(true);
    let secondFailure: unknown;
    try {
      await runSerializedTransaction(db, async (manager) => {
        await manager.query('INSERT INTO proof VALUES(?,?)', ['rejected-again', 'UNCOMMITTED'.repeat(100000)]);
      });
    } catch (error) {
      secondFailure = error;
    }
    expect(isSqliteFull(secondFailure)).toBe(true);
    expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
    const runner = db.createQueryRunner();
    const afterFull = { active: runner.isTransactionActive, depth: Reflect.get(runner, 'transactionDepth'), queue: sqliteWriteQueueSnapshot(db) };
    await db.query('PRAGMA max_page_count=2147483646');
    await runSerializedTransaction(db, async (manager) => {
      await manager.query('INSERT INTO proof VALUES(?,?)', ['after', 'COMMITTED_RECOVERY']);
    });
    const local = await db.query('SELECT id,body FROM proof ORDER BY id');
    const independent = new Database(filename, { readonly: true });
    let observed;
    try {
      observed = independent.query('SELECT id,body FROM proof ORDER BY id').all();
    } finally {
      independent.close();
    }
    console.log(
      JSON.stringify({
        diagnostic: 'REAL_FULL_TRANSACTION_STATE',
        afterFull,
        afterRecovery: { active: runner.isTransactionActive, depth: Reflect.get(runner, 'transactionDepth') },
        local,
        independent: observed,
      }),
    );
    expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
    expect(observed).toEqual(local);
    expect(local).toEqual([
      { id: 'after', body: 'COMMITTED_RECOVERY' },
      { id: 'before', body: 'CONFIRMED' },
    ]);
  } finally {
    await db.destroy();
  }
});

test('nested FULL cannot be swallowed into a false commit or authorize another nested write', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, `nested-full-${randomUUID()}.sqlite`) }).initialize();
  try {
    await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO proof VALUES(?,?)', ['before', 'CONFIRMED']);
    const [{ page_count: pages }] = await db.query('PRAGMA page_count');
    await db.query(`PRAGMA max_page_count=${Number(pages)}`);
    let original: unknown,
      later = 0;
    let result: unknown;
    try {
      await runSerializedTransaction(db, async (manager) => {
        try {
          await runSerializedManagerTransaction(manager, (nested) => nested.query('INSERT INTO proof VALUES(?,?)', ['failed', 'x'.repeat(200000)]));
        } catch (error) {
          original = error;
        }
        try {
          await runSerializedRepositoryWrite({ manager }, async () => {
            later++;
            await manager.query('INSERT INTO proof VALUES(?,?)', ['FORBIDDEN', 'effect']);
          });
        } catch {}
      });
    } catch (error) {
      result = error;
    }
    expect(isSqliteFull(original)).toBe(true);
    expect(result).toBe(original);
    expect(later).toBe(0);
    expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
    expect(await db.query('SELECT id FROM proof')).toEqual([{ id: 'before' }]);
  } finally {
    await db.destroy();
  }
});
test('external live transaction is preserved and rejected without rollback; legitimate ALS nesting still commits', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE proof(id TEXT)');
    const runner = db.createQueryRunner();
    await runner.startTransaction();
    await runner.query('INSERT INTO proof VALUES(?)', ['outer']);
    let attempted = 0;
    await expect(
      runSerializedManagerTransaction(runner.manager, async () => {
        attempted++;
      }),
    ).rejects.toThrow('outside its serialized owner');
    expect(attempted).toBe(0);
    expect(runner.isTransactionActive).toBe(true);
    expect(await runner.query('SELECT id FROM proof')).toEqual([{ id: 'outer' }]);
    await runner.rollbackTransaction();
    expect(await db.query('SELECT id FROM proof')).toEqual([]);
    await runSerializedTransaction(db, (manager) =>
      runSerializedManagerTransaction(manager, (nested) => nested.query('INSERT INTO proof VALUES(?)', ['legitimate'])),
    );
    expect(await db.query('SELECT id FROM proof')).toEqual([{ id: 'legitimate' }]);
  } finally {
    await db.destroy();
  }
});
test('failed repair probe poisons only the current handle, never resets flags or runs later writes, and reopen clears ownership', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, `poison-full-${randomUUID()}.sqlite`) }).initialize();
  try {
    await db.query('CREATE TABLE proof(id TEXT,body TEXT)');
    const [{ page_count: pages }] = await db.query('PRAGMA page_count');
    await db.query(`PRAGMA max_page_count=${Number(pages)}`);
    const runner = db.createQueryRunner(),
      query = runner.query.bind(runner);
    let begins = 0;
    runner.query = async (...args: Parameters<typeof runner.query>) => {
      if (args[0] === 'BEGIN TRANSACTION' && ++begins === 2) throw Object.assign(Error('controlled repair probe rejection'), { code: 'SQLITE_IOERR' });
      return query(...args);
    };
    let original: unknown;
    try {
      await runSerializedTransaction(db, (manager) => manager.query('INSERT INTO proof VALUES(?,?)', ['failed', 'x'.repeat(200000)]));
    } catch (error) {
      original = error;
    }
    expect(isSqliteFull(original)).toBe(true);
    expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: true, depth: 1, poisoned: true });
    let attempted = 0;
    await expect(
      runSerializedTransaction(db, async () => {
        attempted++;
      }),
    ).rejects.toThrow('could not verify autocommit');
    expect(attempted).toBe(0);
    runner.query = query;
    await db.destroy();
    await db.initialize();
    await runSerializedTransaction(db, (manager) => manager.query('INSERT INTO proof VALUES(?,?)', ['reopened', 'owned']));
    expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
  } finally {
    if (db.isInitialized) await db.destroy();
  }
});
