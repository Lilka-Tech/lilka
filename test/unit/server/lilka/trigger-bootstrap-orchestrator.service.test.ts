import { describe, expect, it, mock } from 'bun:test';
import { TriggerBootstrapOrchestrator } from '@/server/lilka/trigger-bootstrap-orchestrator.service';

describe('TriggerBootstrapOrchestrator', () => {
  it('finishes ownership repair and canonical seeds before runtime registration', async () => {
    const calls: string[] = [];
    const orchestrator = new TriggerBootstrapOrchestrator(
      { runBootstrap: mock(async () => calls.push('orphans')) } as never,
      { runBootstrap: mock(async () => calls.push('default-commands')) } as never,
      { runBootstrap: mock(async () => calls.push('system-agencies')) } as never,
      { syncRuntime: mock(async () => calls.push('runtime')) } as never,
    );

    await orchestrator.onApplicationBootstrap();

    expect(calls).toEqual(['orphans', 'default-commands', 'system-agencies', 'runtime']);
  });

  it('does not register runtime when an earlier bootstrap stage fails', async () => {
    const runtime = mock(async () => undefined);
    const orchestrator = new TriggerBootstrapOrchestrator(
      { runBootstrap: async () => undefined } as never,
      { runBootstrap: async () => undefined } as never,
      {
        runBootstrap: async () => {
          throw new Error('seed failed');
        },
      } as never,
      { syncRuntime: runtime } as never,
    );

    await expect(orchestrator.onApplicationBootstrap()).rejects.toThrow('seed failed');
    expect(runtime).not.toHaveBeenCalled();
  });
});
