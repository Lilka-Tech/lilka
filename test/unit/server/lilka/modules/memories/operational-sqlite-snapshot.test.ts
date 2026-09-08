import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { openOperationalSqliteSnapshot } from '@/server/lilka/memories/domain/services/operational-sqlite-snapshot';

it('opens a copied SQLite image without mutating input and rejects incomplete images', () => {
  const source = new Database(':memory:');
  source.exec("CREATE TABLE fixture(value TEXT); INSERT INTO fixture VALUES ('synthetic')");
  const bytes = source.serialize();
  source.close();
  bytes[18] = 2;
  bytes[19] = 2;
  const original = Buffer.from(bytes);
  const db = openOperationalSqliteSnapshot(bytes);
  try {
    expect(db.query('SELECT value FROM fixture').get()).toEqual({ value: 'synthetic' });
    db.exec('DELETE FROM fixture');
    expect(bytes).toEqual(original);
    expect(db.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  } finally {
    db.close();
  }
  expect(() => openOperationalSqliteSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow();
  const changed = Buffer.from(bytes);
  changed[92] ^= 1;
  expect(() => openOperationalSqliteSnapshot(changed)).toThrow();
});
