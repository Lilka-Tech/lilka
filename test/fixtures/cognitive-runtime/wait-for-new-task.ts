import { setTimeout } from 'node:timers/promises';

type ObservedTask = { id: string; status: string };

export async function waitForNewTerminalTask<T extends ObservedTask>(options: {
  readLatest: () => Promise<T | null>;
  priorTaskIds: readonly string[];
  signal: AbortSignal;
  onTask: (task: T) => void;
  pollIntervalMs?: number;
}): Promise<T> {
  const priorTaskIds = new Set(options.priorTaskIds);
  for (;;) {
    options.signal.throwIfAborted();
    const task = await options.readLatest();
    options.signal.throwIfAborted();
    if (task && !priorTaskIds.has(task.id)) {
      options.onTask(task);
      if (['completed', 'failed', 'cancelled'].includes(task.status)) return task;
    }
    await setTimeout(options.pollIntervalMs ?? 200, undefined, { signal: options.signal });
  }
}
