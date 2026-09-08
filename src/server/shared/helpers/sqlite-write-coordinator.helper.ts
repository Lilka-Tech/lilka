import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource, EntityManager } from 'typeorm';

const ownership = new AsyncLocalStorage<{ dataSource: DataSource; active: boolean }>();
const queues = new WeakMap<DataSource, Promise<unknown>>();

/** SQLite has one transaction at a time per connection; coordinate all writers sharing it. */
export function serializeDataSourceWrite<T>(dataSource: DataSource, operation: () => Promise<T>): Promise<T> {
  const owner = ownership.getStore();
  if (owner?.active && owner.dataSource === dataSource) return operation();
  const queued = (queues.get(dataSource) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      const token = { dataSource, active: true };
      return ownership.run(token, async () => {
        try {
          return await operation();
        } finally {
          token.active = false;
        }
      });
    });
  queues.set(dataSource, queued);
  return queued;
}

export function runSerializedTransaction<T>(dataSource: DataSource, operation: (manager: EntityManager) => Promise<T>): Promise<T> {
  return serializeDataSourceWrite(dataSource, () => dataSource.transaction(operation));
}

/** Reuse an explicit transaction manager, otherwise queue the new transaction. */
export function runSerializedManagerTransaction<T>(manager: EntityManager, operation: (transactional: EntityManager) => Promise<T>): Promise<T> {
  if (manager.queryRunner?.isTransactionActive) return operation(manager);
  return serializeDataSourceWrite(manager.connection, () => manager.transaction(operation));
}

/** Coordinate ordinary repository writes with transactions on the same connection. */
export function runSerializedRepositoryWrite<T>(repository: { manager?: EntityManager }, operation: () => Promise<T>): Promise<T> {
  const manager = repository.manager;
  if (!manager || manager.queryRunner?.isTransactionActive) return operation();
  return serializeDataSourceWrite(manager.connection, operation);
}
