import { Database } from 'bun:sqlite';
import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

/** Invoke only inside the gateway's stopped-store callback. */
export async function readOperationalSqliteSnapshot(root: string, authorize: () => Promise<void>): Promise<Buffer> {
  await authorize();
  const hex = await harnessFilesystemIo<unknown>(root, 'db/memory.sqlite', 'readOperationalSqliteSnapshot');
  await authorize();
  if (typeof hex !== 'string' || hex.length < 1024 || hex.length > 8 * 1024 * 1024 || hex.length % 2 || !/^[a-f0-9]+$/.test(hex)) {
    throw new Error('Invalid operational snapshot transport');
  }
  return Buffer.from(hex, 'hex');
}

/** Opens only copied bytes, never an ambient database path. Caller must prove
 * the store is stopped and WAL/SHM/journal are absent before supplying bytes.
 * Header checks are not a substitute for that native filesystem lease. */
export function openOperationalSqliteSnapshot(input: Buffer): Database {
  if (!Buffer.isBuffer(input) || input.length < 512 || input.length > 4 * 1024 * 1024 || !input.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')))
    throw new Error('Invalid operational database snapshot');
  const size = input.readUInt16BE(16),
    pageSize = size === 1 ? 65536 : size;
  if (
    pageSize < 512 ||
    pageSize > 65536 ||
    (pageSize & (pageSize - 1)) !== 0 ||
    input.length % pageSize ||
    input.readUInt32BE(28) * pageSize !== input.length ||
    input.readUInt32BE(24) !== input.readUInt32BE(92) ||
    ![1, 2].includes(input[18]!) ||
    input[18] !== input[19]
  )
    throw new Error('Operational snapshot is not a complete checkpoint');
  const bytes = Buffer.from(input);
  // sqlite3_deserialize cannot operate in WAL mode. Normalize only the owned
  // in-memory copy, as documented by SQLite; original store bytes stay intact.
  bytes[18] = 1;
  bytes[19] = 1;
  const db = Database.deserialize(bytes);
  try {
    const integrity = db.query('PRAGMA quick_check').all();
    if (integrity.length !== 1 || (integrity[0] as { quick_check?: string }).quick_check !== 'ok') throw new Error();
    db.exec('PRAGMA foreign_keys=ON');
    return db;
  } catch {
    db.close();
    throw new Error('Operational snapshot integrity could not be verified');
  }
}
