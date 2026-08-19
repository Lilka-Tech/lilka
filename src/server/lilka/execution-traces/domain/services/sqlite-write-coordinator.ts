import type { DataSource } from 'typeorm';

const queues = new WeakMap<DataSource, Promise<unknown>>();

/** SQLite has one transaction at a time per connection; coordinate all journal writers sharing it. */
export function serializeDataSourceWrite<T>(dataSource: DataSource, operation: () => Promise<T>): Promise<T> {
  const queued = (queues.get(dataSource) ?? Promise.resolve()).catch(() => undefined).then(operation);
  queues.set(dataSource, queued);
  return queued;
}
