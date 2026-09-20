import { describe, expect, it, mock } from 'bun:test';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { LocalBootstrapState } from '@/server/lilka/database/local-bootstrap-state.service';

describe('LilkaBootstrapOrchestrator', () => {
  it('runs only orphan repair before the server listens', async () => {
    const calls: string[] = [];
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      { get: () => ({ runBootstrap: mock(async () => undefined) }) } as never,
      { runAll: mock(async () => calls.push('post-listen')) } as never,
      { runBootstrap: mock(async () => calls.push('orphans')) } as never,
      { runBootstrap: mock(async () => calls.push('system-agencies')) } as never,
      { syncRuntime: mock(async () => calls.push('runtime')) } as never,
      undefined,
      state,
    );

    await orchestrator.onApplicationBootstrap();

    expect(calls).toEqual(['orphans']);
    expect(state.isComplete()).toBe(false);

    await orchestrator.runDeferredBootstrap();
    expect(calls).toEqual(['orphans', 'post-listen', 'runtime', 'system-agencies']);
    expect(state.isComplete()).toBe(true);
  });

  it('does not run deferred bootstrap when orphan repair fails', async () => {
    const postListen = mock(async () => undefined);
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      { get: () => ({ runBootstrap: async () => undefined }) } as never,
      { runAll: postListen } as never,
      {
        runBootstrap: async () => {
          throw new Error('seed failed');
        },
      } as never,
      { runBootstrap: async () => undefined } as never,
      { syncRuntime: async () => undefined } as never,
      undefined,
      state,
    );

    await expect(orchestrator.onApplicationBootstrap()).rejects.toThrow('seed failed');
    expect(postListen).not.toHaveBeenCalled();
    expect(state.isComplete()).toBe(false);
  });
});
