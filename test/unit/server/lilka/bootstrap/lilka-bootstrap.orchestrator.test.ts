import { describe, expect, it, mock } from 'bun:test';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { LocalBootstrapState } from '@/server/lilka/database/local-bootstrap-state.service';

describe('LilkaBootstrapOrchestrator', () => {
  it('finishes ownership repair and canonical seeds before runtime registration', async () => {
    const calls: string[] = [];
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      { runBootstrap: mock(async () => calls.push('orphans')) } as never,
      { runBootstrap: mock(async () => calls.push('system-agencies')) } as never,
      {
        syncRuntime: mock(async () => {
          expect(state.isComplete()).toBe(false);
          calls.push('runtime');
        }),
      } as never,
      undefined,
      undefined,
      state,
    );

    await orchestrator.onApplicationBootstrap();

    expect(calls).toEqual(['orphans', 'system-agencies', 'runtime']);
    expect(state.isComplete()).toBe(true);
  });

  it('does not register runtime when an earlier bootstrap stage fails', async () => {
    const runtime = mock(async () => undefined);
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      { runBootstrap: async () => undefined } as never,
      {
        runBootstrap: async () => {
          throw new Error('seed failed');
        },
      } as never,
      { syncRuntime: runtime } as never,
      undefined,
      undefined,
      state,
    );

    await expect(orchestrator.onApplicationBootstrap()).rejects.toThrow('seed failed');
    expect(runtime).not.toHaveBeenCalled();
    expect(state.isComplete()).toBe(false);
  });
});
