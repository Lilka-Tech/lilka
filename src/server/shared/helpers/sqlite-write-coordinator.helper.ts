import type { DataSource, EntityManager } from 'typeorm';

const queues = new WeakMap<DataSource, Promise<unknown>>();

/** SQLite has one transaction at a time per connection; coordinate all writers sharing it. */
export function serializeDataSourceWrite<T>(dataSource: DataSource, operation: () => Promise<T>): Promise<T> {
  const queued = (queues.get(dataSource) ?? Promise.resolve()).catch(() => undefined).then(operation);
  queues.set(dataSource, queued);
  return queued;
}

export function runSerializedTransaction<T>(dataSource: DataSource, operation: (manager: EntityManager) => Promise<T>): Promise<T> {
  return serializeDataSourceWrite(dataSource, () => dataSource.transaction(operation));
}
