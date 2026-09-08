import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  runSerializedManagerTransaction,
  runSerializedRepositoryWrite,
  runSerializedTransaction,
  serializeDataSourceWrite,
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
