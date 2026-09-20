import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource, EntityManager } from 'typeorm';

const ownership = new AsyncLocalStorage<{ dataSource: DataSource; active: boolean; manager?: EntityManager }>();
const queues = new WeakMap<DataSource, Promise<unknown>>();

// SQLite can transiently reject a write with SQLITE_BUSY/locked when another
// connection (e.g. a second process, a WAL checkpoint, or a concurrent
// transaction) holds the lock longer than the driver's busy_timeout. These are
// recoverable: retry with exponential backoff + jitter before giving up, so a
// finished generation is not lost and no error reaches the UI for a transient lock.
const SQLITE_BUSY_RETRY_ATTEMPTS = 8;
const SQLITE_BUSY_BASE_DELAY_MS = 25;
const SQLITE_BUSY_MAX_DELAY_MS = 400;

function isRetryableSqliteLock(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  // SQLITE_BUSY/LOCKED: another connection/checkpoint holds the lock.
  // "cannot start a transaction within a transaction": a concurrent transaction
  // on the single SQLite connection has not committed yet — this is transient
  // and clears once the in-flight transaction finishes, so retrying (with the
  // same backoff) lets serialized writers proceed instead of failing the boot.
  return /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked|cannot start a transaction within a transaction/i.test(message);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function runWithBusyRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableSqliteLock(error) || attempt >= SQLITE_BUSY_RETRY_ATTEMPTS - 1) throw error;
      const backoff = Math.min(SQLITE_BUSY_BASE_DELAY_MS * 2 ** attempt, SQLITE_BUSY_MAX_DELAY_MS);
      await sleep(backoff / 2 + Math.random() * (backoff / 2));
    }
  }
}

/** SQLite has one transaction at a time per connection; coordinate all writers sharing it. */
export function serializeDataSourceWrite<T>(dataSource: DataSource, operation: () => Promise<T>): Promise<T> {
  const owner = ownership.getStore();
  // A nested write on the same active connection must run inline (no re-queue,
  // no extra retry loop — the outer call already owns the slot and its retries).
  if (owner?.active && owner.dataSource === dataSource) return operation();
  const queued = (queues.get(dataSource) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      const token = { dataSource, active: true };
      return ownership.run(token, async () => {
        try {
          return await runWithBusyRetry(operation);
        } finally {
          token.active = false;
        }
      });
    });
  queues.set(dataSource, queued);
  return queued;
}

export function runSerializedTransaction<T>(dataSource: DataSource, operation: (manager: EntityManager) => Promise<T>): Promise<T> {
  // When already inside a serialized transaction on the same connection, reuse
  // its EntityManager. SQLite allows only one transaction per connection, so
  // opening a second `dataSource.transaction()` here would fail with
  // "cannot start a transaction within a transaction". Reusing the active
  // manager keeps the work in the outer transaction (correct for a single
  // connection) instead of nesting.
  const owner = ownership.getStore();
  if (owner?.active && owner.dataSource === dataSource && owner.manager) return operation(owner.manager);
  return serializeDataSourceWrite(dataSource, () =>
    dataSource.transaction(async (manager) => {
      const store = ownership.getStore();
      const previous = store?.manager;
      if (store) store.manager = manager;
      try {
        return await operation(manager);
      } finally {
        if (store) store.manager = previous;
      }
    }),
  );
}

/** Reuse an explicit transaction manager, otherwise queue the new transaction. */
export function runSerializedManagerTransaction<T>(manager: EntityManager, operation: (transactional: EntityManager) => Promise<T>): Promise<T> {
  if (manager.queryRunner?.isTransactionActive) return operation(manager);
  // If a serialized transaction is already open on this connection, reuse its
  // manager instead of opening a second `manager.transaction()` — SQLite allows
  // one transaction per connection, and nesting throws "cannot start a
  // transaction within a transaction" / leaves a runner whose commit fails with
  // "transaction is not started yet".
  const owner = ownership.getStore();
  if (owner?.active && owner.dataSource === manager.connection && owner.manager) return operation(owner.manager);
  return serializeDataSourceWrite(manager.connection, () => manager.transaction(operation));
}

/** Coordinate ordinary repository writes with transactions on the same connection. */
export function runSerializedRepositoryWrite<T>(repository: { manager?: EntityManager }, operation: () => Promise<T>): Promise<T> {
  const manager = repository.manager;
  if (!manager || manager.queryRunner?.isTransactionActive) return operation();
  return serializeDataSourceWrite(manager.connection, operation);
}
