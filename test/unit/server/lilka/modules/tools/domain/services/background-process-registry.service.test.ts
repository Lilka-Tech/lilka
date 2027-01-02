import { describe, expect, it, mock } from 'bun:test';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

function buildRegistry(): BackgroundProcessRegistry {
  return new BackgroundProcessRegistry(mockLogger);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('BackgroundProcessRegistry', () => {
  it('registers a process and reports it as running before completion', () => {
    const registry = buildRegistry();
    const { promise } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);

    expect(processId).toBeTruthy();
    expect(registry.getStatus(processId)).toEqual({ processId, status: 'running', toolName: 'run_shell' });
  });

  it('transitions to completed and stores the result once the underlying promise resolves', async () => {
    const registry = buildRegistry();
    const { processId } = registry.register('run_shell', async () => 'done');

    // Allow the microtask queue to flush the registration promise chain.
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(registry.getStatus(processId)).toEqual({ processId, status: 'completed', result: 'done', toolName: 'run_shell' });
  });

  it('transitions to failed and stores the error message when the underlying promise rejects', async () => {
    const registry = buildRegistry();
    const { processId } = registry.register('run_shell', async () => {
      throw new Error('boom');
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(registry.getStatus(processId)).toEqual({ processId, status: 'failed', error: 'boom', toolName: 'run_shell' });
  });

  it('returns null status for an unknown process id', () => {
    const registry = buildRegistry();
    expect(registry.getStatus('does-not-exist')).toBeNull();
  });

  it('waitForCompletion resolves immediately if the process already completed', async () => {
    const registry = buildRegistry();
    const { processId } = registry.register('calculate', async () => 42);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const result = await registry.waitForCompletion(processId);
    expect(result).toEqual({ processId, status: 'completed', result: 42 });
  });

  it('waitForCompletion resolves once a still-running process completes', async () => {
    const registry = buildRegistry();
    const { promise, resolve } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);

    const waitPromise = registry.waitForCompletion(processId);
    resolve('finished later');

    const result = await waitPromise;
    expect(result).toEqual({ processId, status: 'completed', result: 'finished later' });
  });

  it('waitForCompletion supports multiple concurrent waiters for the same process', async () => {
    const registry = buildRegistry();
    const { promise, resolve } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);

    const [a, b] = [registry.waitForCompletion(processId), registry.waitForCompletion(processId)];
    resolve('shared result');

    expect(await a).toEqual({ processId, status: 'completed', result: 'shared result' });
    expect(await b).toEqual({ processId, status: 'completed', result: 'shared result' });
  });

  it('waitForCompletion reports failure for an unknown process id', async () => {
    const registry = buildRegistry();
    const result = await registry.waitForCompletion('does-not-exist');
    expect(result.status).toBe('failed');
    expect(result.error).toContain('not found');
  });

  it('waitForCompletion times out when the process never settles', async () => {
    const registry = buildRegistry();
    const { promise } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);

    const result = await registry.waitForCompletion(processId, undefined, 20);
    expect(result.status).toBe('failed');
    expect(result.error).toContain('Timed out');
  });

  it('waitForCompletion aborts immediately when the signal is already aborted', async () => {
    const registry = buildRegistry();
    const { promise } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);
    const controller = new AbortController();
    controller.abort();

    const result = await registry.waitForCompletion(processId, controller.signal);
    expect(result).toEqual({ processId, status: 'failed', error: 'Aborted while waiting' });
  });

  it('waitForCompletion aborts while pending when the signal fires mid-flight', async () => {
    const registry = buildRegistry();
    const { promise } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);
    const controller = new AbortController();

    const waitPromise = registry.waitForCompletion(processId, controller.signal);
    controller.abort();

    const result = await waitPromise;
    expect(result).toEqual({ processId, status: 'failed', error: 'Aborted while waiting' });
  });

  it('waitForCompletion supports uncapped wait when timeoutMs is omitted or 0 and aborts immediately on abortSignal', async () => {
    const registry = buildRegistry();
    const { promise, resolve } = deferred<string>();
    const { processId } = registry.register('run_shell', () => promise);

    const waitZero = registry.waitForCompletion(processId, undefined, 0);
    setTimeout(() => resolve('completed-uncapped'), 15);
    expect(await waitZero).toEqual({ processId, status: 'completed', result: 'completed-uncapped' });

    const { promise: longPromise } = deferred<string>();
    const { processId: abortableId } = registry.register('run_shell', () => longPromise);
    const controller = new AbortController();
    const waitAbort = registry.waitForCompletion(abortableId, controller.signal, 0);
    setTimeout(() => controller.abort(), 10);
    expect(await waitAbort).toEqual({ processId: abortableId, status: 'failed', error: 'Aborted while waiting' });
  });

  it('aborts running child processes when the parent abort signal fires', async () => {
    const registry = buildRegistry();
    const parentController = new AbortController();
    let sawAbort = false;

    registry.register(
      'run_shell',
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            sawAbort = true;
            reject(new Error('aborted'));
          });
        }),
      parentController.signal,
    );

    parentController.abort();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(sawAbort).toBe(true);
  });

  it('onModuleDestroy aborts all running processes and clears internal state', async () => {
    const registry = buildRegistry();
    let aborted = false;
    registry.register(
      'run_shell',
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('shutdown'));
          });
        }),
    );

    registry.onModuleDestroy();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(aborted).toBe(true);
  });
});
