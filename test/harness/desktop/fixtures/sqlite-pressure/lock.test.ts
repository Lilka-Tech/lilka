import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { holdOwnedSqlite } from '../../scenarios/sqlite-pressure-lock.mjs';

test('owned SQLite lock handshake blocks another writer until acknowledged rollback; aborted consumer still cleans actual child', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const database = path.join(process.env.LILKA_DATA_DIR, `lock-${crypto.randomUUID()}.sqlite`),
    db = new Database(database);
  db.exec('CREATE TABLE effects(value INTEGER)');
  const abort = new AbortController();
  let spawned: any;
  const holder = await holdOwnedSqlite({
    environment: { root: process.env.LILKA_DATA_DIR, env: { LILKA_DATABASE_PATH: database } },
    signal: abort.signal,
    spawnOwned: async (command: string, args: string[], options: any) => {
      expect(options.stdio).toEqual(['pipe', 'pipe', 'pipe']);
      return (spawned = spawn(command, args, { cwd: options.cwd, env: process.env, stdio: options.stdio }));
    },
  });
  try {
    expect(holder.events.map((row: any) => row.stage)).toEqual(['ready', 'held']);
    expect(() => db.exec('INSERT INTO effects VALUES(1)')).toThrow(/locked/);
    abort.abort();
  } finally {
    await holder.close();
    await holder.close();
  }
  expect(spawned.exitCode).toBe(0);
  expect(holder.events.at(-1)?.stage).toBe('closed');
  db.exec('INSERT INTO effects VALUES(2)');
  expect(db.query('SELECT value FROM effects').all()).toEqual([{ value: 2 }]);
  db.close();
});

test('missing IPC pipe contract fails closed and waits for actual child exit', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  let child: any;
  await expect(
    holdOwnedSqlite({
      environment: { root: process.env.LILKA_DATA_DIR, env: { LILKA_DATABASE_PATH: path.join(process.env.LILKA_DATA_DIR, 'missing-pipe.sqlite') } },
      spawnOwned: async (command: string, args: string[], options: any) => {
        expect(options.stdio).toEqual(['pipe', 'pipe', 'pipe']);
        child = spawn(command, args, { cwd: options.cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        return child;
      },
    }),
  ).rejects.toThrow('SQLITE_LOCK_PIPE_CONTRACT_REQUIRED');
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
});
