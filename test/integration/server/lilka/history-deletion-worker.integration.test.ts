import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HistoryDeletionWorkerService } from '@/server/lilka/memories/domain/services/history-deletion-worker.service';

it('resumes persisted deletions serially and does not overlap sweeps', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const steps: string[] = [];
  const deletions = {
    runnable: mock(async () => ['first', 'second']),
    removeLocalArtifacts: async (id: string) => {
      steps.push(`local:${id}`);
      if (id === 'first') await gate;
    },
    advanceExecutionCleanup: async (id: string) => {
      steps.push(`execution:${id}`);
    },
  };
  const providers = {
    removeRecords: async (id: string) => {
      steps.push(`remove:${id}`);
    },
    reconcileRecords: async (id: string) => {
      steps.push(`reconcile:${id}`);
    },
    cleanupOperationalSql: async (id: string) => {
      steps.push(`sql:${id}`);
    },
  };
  const worker = new HistoryDeletionWorkerService(deletions as any, providers as any);
  const running = worker.sweep();
  await Promise.resolve();
  await worker.sweep();
  expect(deletions.runnable).toHaveBeenCalledTimes(1);
  release();
  await running;
  expect(steps).toEqual([
    'local:first',
    'execution:first',
    'remove:first',
    'reconcile:first',
    'sql:first',
    'local:second',
    'execution:second',
    'remove:second',
    'reconcile:second',
    'sql:second',
  ]);
  await worker.onModuleDestroy();
  await worker.sweep();
  expect(deletions.runnable).toHaveBeenCalledTimes(1);
});

it('awaits in-flight cleanup on shutdown without starting further provider work', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const provider = mock(async () => {});
  const local = mock(async () => {
    await gate;
  });
  const worker = new HistoryDeletionWorkerService(
    { runnable: async () => ['first', 'second'], removeLocalArtifacts: local } as any,
    { removeRecords: provider, reconcileRecords: provider } as any,
  );
  const running = worker.sweep();
  await Promise.resolve();
  let stopped = false;
  const stopping = worker.onModuleDestroy().then(() => {
    stopped = true;
  });
  await Promise.resolve();
  expect(stopped).toBe(false);
  release();
  await Promise.all([running, stopping]);
  expect(stopped).toBe(true);
  expect(local).toHaveBeenCalledTimes(1);
  expect(provider).not.toHaveBeenCalled();
});

it('continues other authorized deletions after SQL failure and retries on the next sweep', async () => {
  const sqlCalls: string[] = [];
  let failure = true;
  const worker = new HistoryDeletionWorkerService(
    { runnable: async () => ['first', 'second'], removeLocalArtifacts: async () => {}, advanceExecutionCleanup: async () => {} } as any,
    {
      removeRecords: async () => {},
      reconcileRecords: async () => {},
      cleanupOperationalSql: async (id: string) => {
        sqlCalls.push(id);
        if (id === 'first' && failure) throw new Error('synthetic unavailable native adapter');
      },
    } as any,
  );
  try {
    await worker.sweep();
    expect(sqlCalls).toEqual(['first', 'second']);
    failure = false;
    await worker.sweep();
    expect(sqlCalls).toEqual(['first', 'second', 'first', 'second']);
  } finally {
    await worker.onModuleDestroy();
  }
});
