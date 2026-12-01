import { createStreamUpdateScheduler } from '@/client/lilka/utils/stream-update-scheduler';
export class SharedAgencyCacheSubscription {
  private entries = new Map<string, { listeners: Set<(event: unknown) => void>; stop: () => void }>();
  subscribe(key: string, start: (receive: (event: unknown) => void) => () => void, apply: (event: unknown) => void): () => void {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { listeners: new Set(), stop: () => {} };
      this.entries.set(key, entry);
      const owned = entry;
      // All observers write the same query cache; apply once through its current owner.
      entry.listeners.add(apply);
      entry.stop = start((event) => owned.listeners.values().next().value?.(event));
    } else entry.listeners.add(apply);
    const owned = entry;
    return () => {
      owned.listeners.delete(apply);
      if (!owned.listeners.size) {
        owned.stop();
        this.entries.delete(key);
      }
    };
  }
}
export const sharedAgencyCacheSubscription = new SharedAgencyCacheSubscription();
export function createAgencyCacheWriter<T extends { id?: unknown }>(
  read: () => T[],
  write: (tasks: T[]) => void,
  reduce: (tasks: T[], event: unknown) => T[],
  options?: Parameters<typeof createStreamUpdateScheduler>[1],
) {
  let pending: T[] | null = null;
  const changed = new Map<unknown, T>();
  const removed = new Set<unknown>();
  let baseIds = new Set<unknown>();
  const commit = () => {
    if (!pending) return;
    const current = read();
    const merged = new Map(current.filter((task) => !removed.has(task.id)).map((task) => [task.id, task]));
    for (const [id, task] of changed) merged.set(id, task);
    const order = [...new Set([...pending.map((task) => task.id), ...current.map((task) => task.id)])];
    const tasks = order
      .flatMap((id) => {
        const task = merged.get(id);
        return task ? [task] : [];
      })
      .slice(0, 50);
    pending = null;
    changed.clear();
    removed.clear();
    baseIds.clear();
    write(tasks);
  };
  const scheduler = createStreamUpdateScheduler<null>(commit, options);
  return {
    receive(event: unknown) {
      const previous = pending ?? read();
      if (!pending) baseIds = new Set(previous.map((task) => task.id));
      const next = reduce(previous, event);
      if (next === previous) return;
      const previousById = new Map(previous.map((task) => [task.id, task]));
      const nextIds = new Set(next.map((task) => task.id));
      for (const task of next)
        if (previousById.get(task.id) !== task) {
          changed.set(task.id, task);
          removed.delete(task.id);
        }
      for (const task of previous)
        if (!nextIds.has(task.id)) {
          if (baseIds.has(task.id)) removed.add(task.id);
          changed.delete(task.id);
        }
      pending = next.slice(0, 50);
      scheduler.schedule(null);
    },
    dispose() {
      scheduler.cancel();
      commit();
    },
  };
}
