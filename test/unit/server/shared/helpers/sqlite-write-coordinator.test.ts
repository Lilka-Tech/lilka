import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  runSerializedManagerTransaction,
  runSerializedRepositoryWrite,
  runSerializedTransaction,
  serializeDataSourceWrite,
  sqliteWriteQueueSnapshot,
} from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
});
async function database() {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE counter(id integer primary key, value integer)');
  await db.query('INSERT INTO counter VALUES(1, 0)');
  return db;
}

it('registers a manager-owned transaction so nested journal writes share its manager and commit', async () => {
  const db = await database();
  await runSerializedManagerTransaction(db.manager, async (outer) => {
    await runSerializedTransaction(db, async (nested) => {
      expect(nested).toBe(outer);
      await nested.query('UPDATE counter SET value=12 WHERE id=1');
    });
    expect(outer.queryRunner?.isTransactionActive).toBe(true);
  });
  expect(db.createQueryRunner().isTransactionActive).toBe(false);
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 12 }]);
  await expect(
    runSerializedManagerTransaction(db.manager, async () => {
      await runSerializedTransaction(db, (nested) => nested.query('UPDATE counter SET value=13 WHERE id=1'));
      throw new Error('rollback manager-owned transaction');
    }),
  ).rejects.toThrow('rollback manager-owned transaction');
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 12 }]);
});

it('serializes read-modify-write transactions from independent default managers', async () => {
  const db = await database();
  await Promise.all(
    Array.from({ length: 20 }, () =>
      runSerializedManagerTransaction(db.createEntityManager(), async (manager) => {
        const [{ value }] = await manager.query('SELECT value FROM counter WHERE id=1');
        await manager.query('UPDATE counter SET value=? WHERE id=1', [value + 1]);
      }),
    ),
  );
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 20 }]);
});

it('joins an explicit manager so nested writes roll back with the outer transaction and the queue recovers', async () => {
  const db = await database();
  await expect(
    runSerializedTransaction(db, async (manager) => {
      await runSerializedManagerTransaction(manager, async (nested) => {
        expect(nested).toBe(manager);
        await nested.query('UPDATE counter SET value=99 WHERE id=1');
      });
      throw new Error('rollback outer');
    }),
  ).rejects.toThrow('rollback outer');
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 0 }]);
  await runSerializedManagerTransaction(db.manager, (manager) => manager.query('UPDATE counter SET value=1 WHERE id=1'));
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 1 }]);
});

it('allows nested repository writes without deadlocking the owning operation', async () => {
  const db = await database();
  await serializeDataSourceWrite(db, () =>
    runSerializedRepositoryWrite({ manager: db.manager }, () => db.manager.query('UPDATE counter SET value=7 WHERE id=1')),
  );
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 7 }]);
});

it('does not reuse a committed transaction manager for the next transaction in one synchronization slot', async () => {
  const db = await database();
  await serializeDataSourceWrite(db, async () => {
    await runSerializedTransaction(db, (manager) => manager.query('UPDATE counter SET value=1 WHERE id=1'));
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await manager.query('UPDATE counter SET value=2 WHERE id=1');
        throw new Error('second transaction rolls back');
      }),
    ).rejects.toThrow('second transaction rolls back');
  });
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 1 }]);
});

it('does not let a delayed descendant reuse an expired queue owner', async () => {
  const db = await database();
  let releaseChild!: () => void;
  const childGate = new Promise<void>((resolve) => {
    releaseChild = resolve;
  });
  let child!: Promise<unknown>;
  let childCompleted = false;
  await serializeDataSourceWrite(db, async () => {
    child = childGate.then(() =>
      runSerializedRepositoryWrite({ manager: db.manager }, async () => {
        await db.query('UPDATE counter SET value=8 WHERE id=1');
        childCompleted = true;
      }),
    );
  });
  await runSerializedTransaction(db, async () => {
    releaseChild();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(childCompleted).toBe(false);
  });
  await child;
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 8 }]);
});

it('retries a transient SQLITE_BUSY write and eventually succeeds without surfacing the error', async () => {
  const db = await database();
  let attempts = 0;
  const result = await serializeDataSourceWrite(db, async () => {
    attempts += 1;
    if (attempts < 3) throw new Error('SQLITE_BUSY: database is locked');
    await db.query('UPDATE counter SET value=42 WHERE id=1');
    return 'ok';
  });
  expect(result).toBe('ok');
  expect(attempts).toBe(3);
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 42 }]);
});

it('gives up after exhausting retries and rethrows a persistent lock error', async () => {
  const db = await database();
  let attempts = 0;
  await expect(
    serializeDataSourceWrite(db, async () => {
      attempts += 1;
      throw new Error('SQLITE_BUSY: database is locked');
    }),
  ).rejects.toThrow(/SQLITE_BUSY/);
  expect(attempts).toBeGreaterThan(1);
});

it('does not retry non-lock errors', async () => {
  const db = await database();
  let attempts = 0;
  await expect(
    serializeDataSourceWrite(db, async () => {
      attempts += 1;
      throw new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed');
    }),
  ).rejects.toThrow(/UNIQUE constraint/);
  expect(attempts).toBe(1);
});

it('reuses the active transaction manager for a nested runSerializedTransaction instead of opening a second transaction', async () => {
  const db = await database();
  await runSerializedTransaction(db, async (outer) => {
    await outer.query('UPDATE counter SET value=5 WHERE id=1');
    // A nested runSerializedTransaction on the same connection must reuse the
    // active manager (SQLite allows one transaction per connection) — otherwise
    // it throws "cannot start a transaction within a transaction".
    await runSerializedTransaction(db, async (nested) => {
      expect(nested).toBe(outer);
      await nested.query('UPDATE counter SET value=6 WHERE id=1');
    });
  });
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 6 }]);
});

it('nested runSerializedTransaction shares the outer transaction atomicity (rolls back together)', async () => {
  const db = await database();
  await expect(
    runSerializedTransaction(db, async (outer) => {
      await outer.query('UPDATE counter SET value=50 WHERE id=1');
      await runSerializedTransaction(db, async (nested) => nested.query('UPDATE counter SET value=51 WHERE id=1'));
      throw new Error('rollback');
    }),
  ).rejects.toThrow('rollback');
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 0 }]);
});

it('retries the transient nested-transaction error and eventually succeeds', async () => {
  const db = await database();
  let attempts = 0;
  const result = await serializeDataSourceWrite(db, async () => {
    attempts += 1;
    if (attempts < 2) throw new Error('SQLITE_ERROR: cannot start a transaction within a transaction');
    return 'ok';
  });
  expect(result).toBe('ok');
  expect(attempts).toBe(2);
});

it('runSerializedManagerTransaction reuses the active owner transaction instead of opening a second one', async () => {
  const db = await database();
  // Mirrors the journal path: an outer serialized transaction registers its
  // manager, then an inner runSerializedManagerTransaction (invoked with a
  // fresh default manager) must join the active transaction rather than open a
  // second one — otherwise SQLite throws and the eventual commit fails with
  // "Transaction is not started yet".
  await runSerializedTransaction(db, async (outer) => {
    await outer.query('UPDATE counter SET value=3 WHERE id=1');
    await runSerializedManagerTransaction(db.manager, async (nested) => {
      expect(nested).toBe(outer);
      await nested.query('UPDATE counter SET value=4 WHERE id=1');
    });
  });
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 4 }]);
});

it('rolls back a nested runSerializedManagerTransaction with the outer serialized transaction', async () => {
  const db = await database();
  await expect(
    runSerializedTransaction(db, async (outer) => {
      await outer.query('UPDATE counter SET value=30 WHERE id=1');
      await runSerializedManagerTransaction(db.manager, (nested) => nested.query('UPDATE counter SET value=31 WHERE id=1'));
      throw new Error('rollback outer');
    }),
  ).rejects.toThrow('rollback outer');
  expect(await db.query('SELECT value FROM counter WHERE id=1')).toEqual([{ value: 0 }]);
});

it('A04 bounds and instruments the shared SQLite queue, awaits capacity and cancels waiting journal admission', async () => {
  const db = await database();
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const blocked = serializeDataSourceWrite(db, async () => {
    await barrier;
  });
  await Promise.resolve();
  await Promise.resolve();
  const queued = Array.from({ length: 1024 }, () => serializeDataSourceWrite(db, async () => undefined));
  expect(sqliteWriteQueueSnapshot(db)).toMatchObject({ active: 1, queued: 1024, maxQueued: 1024 });
  await expect(serializeDataSourceWrite(db, async () => undefined)).rejects.toThrow('queue full');
  let admitted = false;
  const journal = serializeDataSourceWrite(
    db,
    async () => {
      admitted = true;
    },
    { waitForCapacity: true },
  );
  const abort = new AbortController();
  const cancelled = serializeDataSourceWrite(
    db,
    async () => {
      throw new Error('must never execute');
    },
    { waitForCapacity: true, signal: abort.signal },
  );
  abort.abort(new Error('fixture admission cancelled'));
  await expect(cancelled).rejects.toThrow('fixture admission cancelled');
  expect(admitted).toBe(false);
  expect(sqliteWriteQueueSnapshot(db).waitingForCapacity).toBe(1);
  release();
  await Promise.all([blocked, journal, ...queued]);
  expect(admitted).toBe(true);
  expect(sqliteWriteQueueSnapshot(db)).toMatchObject({ active: 0, queued: 0, waitingForCapacity: 0 });
});
