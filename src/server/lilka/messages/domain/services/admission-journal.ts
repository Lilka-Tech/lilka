import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const processEpoch = randomUUID();
export class AdmissionJournal {
  private ready?: { connection: unknown; operation: Promise<void> };
  private last: Promise<void> = Promise.resolve();
  private pending = 0;
  private failure?: unknown;
  constructor(
    private db: DataSource,
    readonly epoch = processEpoch,
    readonly limits = { rows: 10000, pending: 1024, keyBytes: 256 },
  ) {}
  initialize(): Promise<void> {
    if (!this.db.isInitialized || !('databaseConnection' in this.db.driver) || !this.db.driver.databaseConnection)
      return Promise.reject(new Error('ADMISSION_JOURNAL_CONNECTION_REQUIRED'));
    const connection = this.db.driver.databaseConnection;
    if (this.ready?.connection === connection) return this.ready.operation;
    if (this.ready && this.pending) return Promise.reject(new Error('ADMISSION_JOURNAL_REOPEN_PENDING'));
    if (this.ready) {
      this.failure = undefined;
      this.last = Promise.resolve();
    }
    const operation = Promise.resolve().then(() =>
      runSerializedTransaction(this.db, async (manager) => {
        await manager.query(
          'CREATE TABLE IF NOT EXISTS execution_admission_state (requestId TEXT PRIMARY KEY,epoch TEXT NOT NULL,teamId TEXT NOT NULL,providerId TEXT NOT NULL,state TEXT NOT NULL,updatedAt TEXT NOT NULL)',
        );
        await manager.query(
          "UPDATE execution_admission_state SET state='interrupted',updatedAt=? WHERE epoch<>? AND state IN ('queued','running','suspended')",
          [new Date().toISOString(), this.epoch],
        );
      }),
    );
    const observed = operation.catch((error) => {
      this.failure = error;
      throw error;
    });
    this.ready = { connection, operation: observed };
    return observed;
  }
  snapshot() {
    return { pending: this.pending, failed: Boolean(this.failure), limits: this.limits };
  }
  record(requestId: string, scope: { team: string; provider: string }, state: 'queued' | 'running' | 'suspended' | 'cancelled' | 'failed'): Promise<void> {
    const connection = 'databaseConnection' in this.db.driver ? this.db.driver.databaseConnection : undefined;
    if (this.failure && this.ready?.connection === connection) return Promise.reject(this.failure);
    if ([requestId, this.epoch, scope.team, scope.provider].some((key) => Buffer.byteLength(key) > this.limits.keyBytes))
      return Promise.reject(new Error('ADMISSION_JOURNAL_KEY_TOO_LARGE'));
    if (this.pending >= this.limits.pending) return Promise.reject(new Error('ADMISSION_JOURNAL_BACKPRESSURE'));
    const initialized = this.initialize();
    void initialized.catch(() => {});
    this.pending++;
    const next = this.last.then(async () => {
      await initialized;
      await runSerializedTransaction(this.db, async (manager) => {
        if (state === 'queued') {
          const [row] = await manager.query('SELECT COUNT(*) AS count FROM execution_admission_state');
          const remove = Math.max(0, row.count - this.limits.rows + 1);
          if (remove)
            await manager.query(
              "DELETE FROM execution_admission_state WHERE requestId IN (SELECT requestId FROM execution_admission_state WHERE state IN ('suspended','cancelled','failed','interrupted') ORDER BY rowid LIMIT ?)",
              [remove],
            );
          const [retained] = await manager.query('SELECT COUNT(*) AS count FROM execution_admission_state');
          if (retained.count >= this.limits.rows) throw new Error('ADMISSION_JOURNAL_QUOTA');
        }
        await manager.query(
          'INSERT INTO execution_admission_state(requestId,epoch,teamId,providerId,state,updatedAt) VALUES (?,?,?,?,?,?) ON CONFLICT(requestId) DO UPDATE SET state=excluded.state,updatedAt=excluded.updatedAt',
          [requestId, this.epoch, scope.team, scope.provider, state, new Date().toISOString()],
        );
      });
    });
    const owned = next
      .catch((error) => {
        this.failure = error;
        throw error;
      })
      .finally(() => {
        this.pending--;
      });
    this.last = owned;
    return owned;
  }
  async flush() {
    await this.last;
  }
}
const journals = new WeakMap<DataSource, { connection: unknown; journal: AdmissionJournal }>();
export function admissionJournalFor(db?: DataSource) {
  if (!db) return undefined;
  const connection = 'databaseConnection' in db.driver ? db.driver.databaseConnection : undefined;
  let saved = journals.get(db);
  if (saved && saved.connection !== connection && saved.journal.snapshot().pending) throw new Error('ADMISSION_JOURNAL_REOPEN_PENDING');
  if (!saved || saved.connection !== connection) {
    saved = { connection, journal: new AdmissionJournal(db) };
    journals.set(db, saved);
  }
  return saved.journal;
}
