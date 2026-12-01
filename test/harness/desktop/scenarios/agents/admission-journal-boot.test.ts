import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AdmissionJournal, admissionJournalFor } from '@/server/lilka/messages/domain/services/admission-journal';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const filename = join(process.env.LILKA_DATA_DIR, `admission-boot-${randomUUID()}.sqlite`);
  const open = () => new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
  return { db: await open(), open };
}
const scope = { team: 'team', provider: 'provider' };

test('eager epoch boot interrupts only old queued/running/suspended states without any new inference record', async () => {
  const f = await fixture();
  try {
    const old = new AdmissionJournal(f.db, 'old');
    for (const state of ['queued', 'running', 'suspended', 'cancelled', 'failed'] as const) await old.record(state, scope, state);
    await f.db.destroy();
    await f.db.initialize();
    const current = new AdmissionJournal(f.db, 'new');
    await Promise.all([current.initialize(), current.initialize()]);
    const rows = await f.db.query('SELECT requestId,epoch,state FROM execution_admission_state ORDER BY requestId');
    expect(rows).toEqual([
      { requestId: 'cancelled', epoch: 'old', state: 'cancelled' },
      { requestId: 'failed', epoch: 'old', state: 'failed' },
      { requestId: 'queued', epoch: 'old', state: 'interrupted' },
      { requestId: 'running', epoch: 'old', state: 'interrupted' },
      { requestId: 'suspended', epoch: 'old', state: 'interrupted' },
    ]);
    expect(current.snapshot().pending).toBe(0);
    expect((await f.db.query('SELECT COUNT(*) AS count FROM execution_admission_state'))[0].count).toBe(5);
  } finally {
    await f.db.destroy();
  }
});

test('current epoch active records are immutable across initialized peers, new DataSource and same-object reopen', async () => {
  const f = await fixture();
  let other: DataSource | undefined;
  try {
    const journal = admissionJournalFor(f.db)!;
    await journal.initialize();
    await journal.record('live', scope, 'running');
    const before = await f.db.query('SELECT * FROM execution_admission_state');
    other = await f.open();
    await admissionJournalFor(other)!.initialize();
    expect(await other.query('SELECT * FROM execution_admission_state')).toEqual(before);
    await other.destroy();
    other = undefined;
    await f.db.destroy();
    await f.db.initialize();
    const reopened = admissionJournalFor(f.db)!;
    expect(reopened).not.toBe(journal);
    await reopened.initialize();
    expect(await f.db.query('SELECT * FROM execution_admission_state')).toEqual(before);
    await reopened.record('next', scope, 'queued');
    expect(reopened.snapshot().pending).toBe(0);
  } finally {
    if (other?.isInitialized) await other.destroy();
    await f.db.destroy();
  }
});

test('boot update failure is atomic and cached; new connection can explicitly recover', async () => {
  const f = await fixture();
  try {
    const old = new AdmissionJournal(f.db, 'old');
    await old.record('one', scope, 'running');
    await old.record('two', scope, 'suspended');
    await f.db.query(
      "CREATE TRIGGER reject_boot BEFORE UPDATE ON execution_admission_state WHEN NEW.requestId='two' BEGIN SELECT RAISE(ABORT,'boot update failure'); END",
    );
    const before = await f.db.query('SELECT * FROM execution_admission_state ORDER BY requestId');
    const current = new AdmissionJournal(f.db, 'new');
    await expect(current.initialize()).rejects.toThrow('boot update failure');
    expect(await f.db.query('SELECT * FROM execution_admission_state ORDER BY requestId')).toEqual(before);
    await f.db.query('DROP TRIGGER reject_boot');
    await expect(current.initialize()).rejects.toThrow('boot update failure');
    await f.db.destroy();
    await f.db.initialize();
    await current.initialize();
    expect(await f.db.query('SELECT DISTINCT state FROM execution_admission_state')).toEqual([{ state: 'interrupted' }]);
  } finally {
    await f.db.destroy();
  }
});

test('real application DataSource initializer awaits old-epoch reconciliation before returning ready', async () => {
  const f = await fixture();
  let reopened: DataSource | undefined;
  try {
    const old = new AdmissionJournal(f.db, 'previous-process');
    await old.record('old-running', scope, 'running');
    await old.record('old-suspended', scope, 'suspended');
    const database = f.db.options.database;
    await f.db.destroy();
    const { initializeLilkaDataSource } = await import('@/server/lilka/bootstrap/initialize-lilka-data-source');
    reopened = await initializeLilkaDataSource({ type: 'sqlite', database: database as string, entities: [], synchronize: false });
    expect(await reopened.query('SELECT requestId,state FROM execution_admission_state ORDER BY requestId')).toEqual([
      { requestId: 'old-running', state: 'interrupted' },
      { requestId: 'old-suspended', state: 'interrupted' },
    ]);
    expect(admissionJournalFor(reopened)!.snapshot().pending).toBe(0);
  } finally {
    if (reopened?.isInitialized) await reopened.destroy();
    if (f.db.isInitialized) await f.db.destroy();
  }
});

test('factory refuses a reopened handle while the previous journal still owns a real pending SQLite operation', async () => {
  const f = await fixture();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const original = f.db.query.bind(f.db);
  try {
    const journal = admissionJournalFor(f.db)!;
    await journal.initialize();
    // Hold the real driver's INSERT before dispatch; the journal owns this asynchronous operation until it rejects/commits.
    const runner = f.db.createQueryRunner(),
      query = runner.query.bind(runner);
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    runner.query = async (sql, parameters, useStructuredResult) => {
      if (sql.startsWith('INSERT INTO execution_admission_state(')) {
        entered();
        await gate;
      }
      return query(sql, parameters, useStructuredResult);
    };
    const record = journal.record('held', scope, 'queued');
    const settled = record.then(
      () => undefined,
      (error) => error,
    );
    await ready;
    expect(journal.snapshot().pending).toBe(1);
    await f.db.destroy();
    await f.db.initialize();
    expect(() => admissionJournalFor(f.db)).toThrow('ADMISSION_JOURNAL_REOPEN_PENDING');
    release();
    await settled;
    runner.query = query;
    expect(journal.snapshot().pending).toBe(0);
  } finally {
    release();
    f.db.query = original;
    if (f.db.isInitialized) await f.db.destroy();
  }
});
