import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource, EntityManager } from 'typeorm';
import { isSqliteFull } from './sqlite-storage-error.helper';

const ownership = new AsyncLocalStorage<{ dataSource: DataSource; active: boolean; manager?: EntityManager; fullFailure?: unknown }>();
const queues = new WeakMap<DataSource, Promise<unknown>>();
const queueStates = new WeakMap<DataSource, { queued: number; active: number; peak: number; waiters: Set<() => void> }>();
const MAX_QUEUED_WRITES = 1024;
const transactionPoison = new WeakMap<DataSource, { handle: unknown; error: Error }>();
export class SqliteTransactionRecoveryError extends Error {
  readonly code = 'SQLITE_TRANSACTION_RECOVERY_REQUIRED';
}
function sqliteHandle(dataSource: DataSource): unknown {
  return Reflect.get(dataSource.driver, 'databaseConnection');
}
function sqliteTransactionState(dataSource: DataSource) {
  const runner = dataSource.createQueryRunner();
  return { runner, active: runner.isTransactionActive, depth: Reflect.get(runner, 'transactionDepth') as unknown };
}
/** Metadata only. A stale driver flag is not proof of a real SQLite transaction. */
export function sqliteTransactionSnapshot(dataSource: DataSource) {
  if (dataSource.options?.type !== 'sqlite') return { supported: false as const };
  const state = sqliteTransactionState(dataSource),
    poison = transactionPoison.get(dataSource);
  return {
    supported: true as const,
    active: state.active,
    depth: typeof state.depth === 'number' ? state.depth : null,
    poisoned: Boolean(poison && poison.handle === sqliteHandle(dataSource)),
  };
}
function assertHealthySqliteOwner(dataSource: DataSource) {
  if (dataSource.options?.type !== 'sqlite') return;
  const poison = transactionPoison.get(dataSource);
  if (poison && poison.handle === sqliteHandle(dataSource)) throw poison.error;
  if (poison) transactionPoison.delete(dataSource);
  const state = sqliteTransactionState(dataSource);
  if (state.active || state.depth !== 0) throw new SqliteTransactionRecoveryError('SQLite transaction is active outside its serialized owner');
}
async function repairOwnedFull(dataSource: DataSource): Promise<void> {
  const state = sqliteTransactionState(dataSource);
  try {
    // The failed outer operation and TypeORM rollback have actually settled.
    // This slot began without an outer transaction and remains exclusively owned.
    try {
      await state.runner.query('ROLLBACK');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/^SQLITE_ERROR: cannot rollback - no transaction is active$/.test(message)) throw error;
    }
    // Prove actual autocommit independently of TypeORM's cached flags. These raw
    // probes do not consult or increment transactionDepth. Never reset on BUSY,
    // IOERR, a live outer transaction, or a failed probe/rollback.
    await state.runner.query('BEGIN TRANSACTION');
    await state.runner.query('ROLLBACK');
    if (!Number.isSafeInteger(state.depth) || Number(state.depth) < 0 || !Reflect.set(state.runner, 'transactionDepth', 0))
      throw new Error('SQLite driver transaction state is unsupported');
    if (
      !Reflect.set(state.runner, 'isTransactionActive', false) ||
      state.runner.isTransactionActive !== false ||
      Reflect.get(state.runner, 'transactionDepth') !== 0
    )
      throw new Error('SQLite driver transaction state reset was not acknowledged');
  } catch {
    const error = new SqliteTransactionRecoveryError('SQLite transaction recovery could not verify autocommit');
    transactionPoison.set(dataSource, { handle: sqliteHandle(dataSource), error });
    throw error;
  }
}
async function nestedWrite<T>(owner: { fullFailure?: unknown }, operation: () => Promise<T>): Promise<T> {
  if (owner.fullFailure) throw owner.fullFailure;
  try {
    return await operation();
  } catch (error) {
    if (isSqliteFull(error)) owner.fullFailure ??= error;
    throw error;
  }
}

export class SqliteWriteCapacityError extends Error {
  readonly code = 'SQLITE_WRITE_CAPACITY_EXCEEDED';
}
function queueState(dataSource: DataSource) {
  let state = queueStates.get(dataSource);
  if (!state) {
    state = { queued: 0, active: 0, peak: 0, waiters: new Set() };
    queueStates.set(dataSource, state);
  }
  return state;
}
export function sqliteWriteQueueSnapshot(dataSource: DataSource) {
  const state = queueState(dataSource);
  return { queued: state.queued, active: state.active, peakQueued: state.peak, waitingForCapacity: state.waiters.size, maxQueued: MAX_QUEUED_WRITES };
}
type WriteAdmission = { waitForCapacity?: boolean; signal?: AbortSignal };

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
export async function serializeDataSourceWrite<T>(dataSource: DataSource, operation: () => Promise<T>, admission: WriteAdmission = {}): Promise<T> {
  const owner = ownership.getStore();
  // A nested write on the same active connection must run inline (no re-queue,
  // no extra retry loop — the outer call already owns the slot and its retries).
  if (owner?.active && owner.dataSource === dataSource) return nestedWrite(owner, operation);
  const state = queueState(dataSource);
  if (admission.signal?.aborted) return Promise.reject(admission.signal.reason ?? new Error('SQLite write cancelled'));
  while (state.queued >= MAX_QUEUED_WRITES) {
    if (!admission.waitForCapacity || state.waiters.size >= MAX_QUEUED_WRITES)
      return Promise.reject(new SqliteWriteCapacityError('SQLite write admission queue full'));
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        state.waiters.delete(wake);
        admission.signal?.removeEventListener('abort', abort);
        resolve();
      };
      const abort = () => {
        state.waiters.delete(wake);
        reject(admission.signal?.reason ?? new Error('SQLite write cancelled'));
      };
      state.waiters.add(wake);
      admission.signal?.addEventListener('abort', abort, { once: true });
    });
  }
  state.queued++;
  state.peak = Math.max(state.peak, state.queued);

  const queued = (queues.get(dataSource) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      state.queued--;
      state.active++;
      const wake = state.waiters.values().next().value;
      wake?.();
      const token = { dataSource, active: true };
      return ownership.run(token, async () => {
        try {
          assertHealthySqliteOwner(dataSource);
          try {
            const result = await runWithBusyRetry(operation);
            if (ownership.getStore()?.fullFailure) throw ownership.getStore()!.fullFailure;
            return result;
          } catch (error) {
            if (isSqliteFull(error) && dataSource.options?.type === 'sqlite') {
              // Preserve the original FULL even when repair fails. The bounded
              // poison descriptor prevents later writers claiming success.
              await repairOwnedFull(dataSource).catch(() => undefined);
            }
            throw error;
          }
        } finally {
          token.active = false;
          state.active--;
        }
      });
    });
  queues.set(dataSource, queued);
  return queued;
}

export function runSerializedTransaction<T>(
  dataSource: DataSource,
  operation: (manager: EntityManager) => Promise<T>,
  admission: WriteAdmission = {},
): Promise<T> {
  // When already inside a serialized transaction on the same connection, reuse
  // its EntityManager. SQLite allows only one transaction per connection, so
  // opening a second `dataSource.transaction()` here would fail with
  // "cannot start a transaction within a transaction". Reusing the active
  // manager keeps the work in the outer transaction (correct for a single
  // connection) instead of nesting.
  const owner = ownership.getStore();
  if (owner?.active && owner.dataSource === dataSource && owner.manager) return nestedWrite(owner, () => operation(owner.manager!));
  return serializeDataSourceWrite(
    dataSource,
    () =>
      dataSource.transaction(async (manager) => {
        const store = ownership.getStore();
        const previous = store?.manager;
        if (store) store.manager = manager;
        try {
          const result = await operation(manager);
          if (store?.fullFailure) throw store.fullFailure;
          return result;
        } finally {
          if (store) store.manager = previous;
        }
      }),
    admission,
  );
}

/** Reuse an explicit transaction manager, otherwise queue the new transaction. */
export function runSerializedManagerTransaction<T>(manager: EntityManager, operation: (transactional: EntityManager) => Promise<T>): Promise<T> {
  // If a serialized transaction is already open on this connection, reuse its
  // manager instead of opening a second `manager.transaction()` — SQLite allows
  // one transaction per connection, and nesting throws "cannot start a
  // transaction within a transaction" / leaves a runner whose commit fails with
  // "transaction is not started yet".
  const owner = ownership.getStore();
  if (owner?.active && owner.dataSource === manager.connection && owner.manager) return nestedWrite(owner, () => operation(owner.manager!));
  return runSerializedTransaction(manager.connection, operation);
}

/** Coordinate ordinary repository writes with transactions on the same connection. */
export function runSerializedRepositoryWrite<T>(repository: { manager?: EntityManager }, operation: () => Promise<T>): Promise<T> {
  const manager = repository.manager;
  if (!manager) return operation();
  return serializeDataSourceWrite(manager.connection, operation);
}
