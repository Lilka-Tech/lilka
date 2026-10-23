import { expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  ensureDialogueStorageBudget,
  dialogueStorageUsage,
  DIALOGUE_STORAGE_MAX_BYTES,
} from '@/server/lilka/messages/domain/services/dialogue-storage-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
async function fixture(options = { bytes: 2000, rows: 8 }) {
  if (!process.env.LILKA_DATA_DIR || !process.env.LILKA_HARNESS_RUN_ID) throw Error('PRIVATE_H01_REQUIRED');
  const directory = path.join(process.env.LILKA_DATA_DIR, 'dialogue-quota-' + crypto.randomUUID());
  await mkdir(directory);
  const queries: string[] = [];
  const logger: any = {
    logQuery: (sql: string) => queries.push(sql),
    logQueryError: () => {},
    logQuerySlow: () => {},
    logSchemaBuild: () => {},
    logMigration: () => {},
    log: () => {},
  };
  const db = await new DataSource({ type: 'sqlite', database: path.join(directory, 'dialogue.db'), logger, logging: ['query'] }).initialize();
  await runSerializedTransaction(db, (m) => ensureDialogueStorageBudget(m, options));
  return {
    db,
    queries,
    usage: () => dialogueStorageUsage(db.manager),
    ensure: () => runSerializedTransaction(db, (m) => ensureDialogueStorageBudget(m)),
  };
}
async function pending(db: DataSource, id = 'q', payload = '{}') {
  await db.query("INSERT INTO subagent_dialogue_record VALUES(?,?,?,'pending',?,NULL)", [id, 'run-' + id, 'child', payload]);
}
async function actual(db: DataSource) {
  const [r] = await db.query(
    "SELECT COALESCE(SUM(256+length(CAST(questionId AS BLOB))+length(CAST(runId AS BLOB))+length(CAST(subagentId AS BLOB))+length(CAST(payload AS BLOB))+MAX(128,length(CAST(COALESCE(outcome,'') AS BLOB)))),0) AS bytes,COUNT(*) AS rows FROM subagent_dialogue_record",
  );
  const [c] = await db.query(
    'SELECT COALESCE(SUM(264+length(CAST(runId AS BLOB))),0) AS bytes,COUNT(*) AS rows FROM subagent_dialogue_context_budget',
  );
  return { usedBytes: r.bytes + c.bytes, usedRows: r.rows + c.rows };
}
test('global dialogue raw insert/update/upsert/replace/delete counters match both tables and never count context referenced body', async () => {
  const f = await fixture();
  try {
    await pending(f.db, 'á', 'π');
    await f.db.query('INSERT INTO subagent_dialogue_context_budget VALUES(?,?)', ['context', 1024 * 1024]);
    let a = await actual(f.db);
    expect(await f.usage()).toMatchObject(a);
    expect(a.usedBytes).toBeLessThan(1000);
    await f.db.query(
      "INSERT INTO subagent_dialogue_record VALUES(?,?,?,'pending',?,NULL) ON CONFLICT(questionId) DO UPDATE SET payload=excluded.payload",
      ['á', 'run-á', 'child', 'larger'],
    );
    expect(await f.usage()).toMatchObject(await actual(f.db));
    await f.db.query("INSERT OR REPLACE INTO subagent_dialogue_record VALUES(?,?,?,'pending',?,NULL)", ['á', 'run-á', 'child', 'replacement']);
    expect(await f.usage()).toMatchObject(await actual(f.db));
    await f.db.query("UPDATE subagent_dialogue_record SET payload='x',questionId='new-id' WHERE questionId='á'");
    expect(await f.usage()).toMatchObject(await actual(f.db));
    await f.db.query('DELETE FROM subagent_dialogue_record');
    await f.db.query('DELETE FROM subagent_dialogue_context_budget');
    expect(await f.usage()).toMatchObject({ usedBytes: 0, usedRows: 0 });
  } finally {
    await f.db.destroy();
  }
});
test('full quota permits pre-reserved cancellation, zero/shrinking updates and deletions but rejects growth atomically', async () => {
  const f = await fixture();
  try {
    await pending(f.db);
    const before = await f.usage();
    await f.db.query('UPDATE subagent_dialogue_storage_budget SET maxBytes=usedBytes,maxRows=usedRows');
    await expect(pending(f.db, 'new')).rejects.toThrow('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
    await expect(f.db.query("UPDATE subagent_dialogue_record SET payload=payload||'growth'")).rejects.toThrow(
      'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED',
    );
    await f.db.query("UPDATE subagent_dialogue_record SET state='cancelled',outcome=?", [
      JSON.stringify({ status: 'cancelled', reason: 'interrupted_restart' }),
    ]);
    expect(await f.usage()).toMatchObject({ usedBytes: before!.usedBytes, usedRows: before!.usedRows });
    await f.db.query("UPDATE subagent_dialogue_record SET payload='' ");
    expect((await f.usage())!.usedBytes).toBe(before!.usedBytes - 2);
    await f.db.query('DELETE FROM subagent_dialogue_record');
    expect(await f.usage()).toMatchObject({ usedBytes: 0, usedRows: 0 });
  } finally {
    await f.db.destroy();
  }
});
test('storage overflow and transaction rollback preserve prefix and independent run rows', async () => {
  const f = await fixture();
  try {
    await pending(f.db);
    const before = await f.usage();
    await expect(
      runSerializedTransaction(f.db, async (m) => {
        await m.query("INSERT INTO subagent_dialogue_context_budget VALUES('second',1)");
        throw Error('injected disk failure');
      }),
    ).rejects.toThrow('injected disk failure');
    expect(await f.usage()).toEqual(before);
    expect((await f.db.query('SELECT * FROM subagent_dialogue_context_budget')).length).toBe(0);
    await expect(pending(f.db, 'oversize', 'x'.repeat(2001))).rejects.toThrow('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
    expect(await f.usage()).toEqual(before);
    expect((await f.db.query('SELECT payload FROM subagent_dialogue_record'))[0].payload).toBe('{}');
    await expect(f.db.query("UPDATE subagent_dialogue_record SET state='cancelled',outcome=?", ['x'.repeat(2001)])).rejects.toThrow(
      'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED',
    );
    expect(await f.usage()).toEqual(before);
  } finally {
    await f.db.destroy();
  }
});
test('warm ensure never rescans payload tables and reopen keeps exact accounting and limits', async () => {
  const f = await fixture();
  try {
    await pending(f.db);
    const before = await f.usage();
    f.queries.length = 0;
    await f.ensure();
    await f.ensure();
    expect(f.queries.some((sql) => /SUM\(/i.test(sql))).toBe(false);
    await f.db.destroy();
    await f.db.initialize();
    await f.ensure();
    expect(await f.usage()).toEqual(before);
    expect(await f.usage()).toMatchObject(await actual(f.db));
  } finally {
    await f.db.destroy();
  }
});
test('legacy rows are counted once at initialization and above-quota data can shrink or cancel without purge', async () => {
  const f = await fixture();
  try {
    await f.db.query('DROP TABLE subagent_dialogue_record');
    await f.db.query('DROP TABLE subagent_dialogue_context_budget');
    await f.db.query('DROP TABLE subagent_dialogue_storage_row');
    await f.db.query('DROP TABLE subagent_dialogue_storage_budget');
    await f.db.query(
      'CREATE TABLE subagent_dialogue_record(questionId TEXT PRIMARY KEY,runId TEXT NOT NULL,subagentId TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL,outcome TEXT)',
    );
    await pending(f.db, 'legacy', 'x'.repeat(2500));
    await runSerializedTransaction(f.db, (m) => ensureDialogueStorageBudget(m, { bytes: 1000, rows: 1 }));
    expect(await f.usage()).toMatchObject(await actual(f.db));
    await f.db.query("UPDATE subagent_dialogue_record SET state='cancelled',outcome=?", [
      JSON.stringify({ status: 'cancelled', reason: 'interrupted_restart' }),
    ]);
    await expect(pending(f.db, 'new')).rejects.toThrow('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
    await f.db.query("UPDATE subagent_dialogue_record SET payload=''");
    expect((await f.usage())!.usedBytes).toBeLessThan(1000);
  } finally {
    await f.db.destroy();
  }
});
test('invalid counter, missing trigger and invalid rows/limits fail closed', async () => {
  const f = await fixture();
  try {
    await expect(runSerializedTransaction(f.db, (m) => ensureDialogueStorageBudget(m, { bytes: DIALOGUE_STORAGE_MAX_BYTES + 1 }))).rejects.toThrow(
      'INVALID_LIMIT',
    );
    await expect(f.db.query("INSERT INTO subagent_dialogue_context_budget VALUES('bad',-1)")).rejects.toThrow('ROW_INVALID');
    await f.db.query('PRAGMA ignore_check_constraints=ON');
    await f.db.query('UPDATE subagent_dialogue_storage_budget SET usedBytes=-1');
    await expect(f.ensure()).rejects.toThrow('COUNTER_INVALID');
    await expect(pending(f.db)).rejects.toThrow('COUNTER_INVALID');
    await expect(f.usage()).rejects.toThrow('COUNTER_INVALID');
    await f.db.query('UPDATE subagent_dialogue_storage_budget SET usedBytes=0');
    await f.db.query('DROP TRIGGER lilka_dialogue_subagent_dialogue_record_insert');
    await expect(f.ensure()).rejects.toThrow('TRIGGER_MISSING');
  } finally {
    await f.db.destroy();
  }
});

test('two file connections cannot exceed the shared quota and oversized identity bytes are charged', async () => {
  const f = await fixture({ bytes: 500, rows: 1 });
  const other = await new DataSource({ type: 'sqlite', database: (f.db.options as any).database }).initialize();
  try {
    const attempts = await Promise.allSettled([pending(f.db, 'a'), pending(other, 'b')]);
    expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((x) => x.status === 'rejected')).toHaveLength(1);
    expect(await f.usage()).toMatchObject(await actual(f.db));
    expect((await f.usage())!.usedRows).toBe(1);
    await f.db.query('DELETE FROM subagent_dialogue_record');
    await expect(pending(f.db, 'x'.repeat(501))).rejects.toThrow('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
    expect(await f.usage()).toMatchObject({ usedBytes: 0, usedRows: 0 });
  } finally {
    await other.destroy();
    await f.db.destroy();
  }
});

test('replace remains exact with recursive delete triggers and malformed row ledger refuses mutation', async () => {
  const f = await fixture();
  try {
    await pending(f.db);
    await f.db.query('PRAGMA recursive_triggers=ON');
    await f.db.query("INSERT OR REPLACE INTO subagent_dialogue_record VALUES('q','run-q','child','pending','new',NULL)");
    expect(await f.usage()).toMatchObject(await actual(f.db));
    await f.db.query('UPDATE subagent_dialogue_storage_row SET bytes=bytes+1');
    await expect(f.db.query("UPDATE subagent_dialogue_record SET payload='x'")).rejects.toThrow('COUNTER_INVALID');
    await expect(pending(f.db)).rejects.toThrow('COUNTER_INVALID');
  } finally {
    await f.db.destroy();
  }
});
