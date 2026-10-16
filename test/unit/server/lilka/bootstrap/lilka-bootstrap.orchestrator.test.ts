import { describe, expect, it, mock } from 'bun:test';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { HookDefinitionDecisionPreludeSeed } from '@/server/lilka/hooks/outbound/migration/hook-definition-decision-prelude.seed';
import { SyncProjectAgencyLinksSeed } from '@/server/lilka/projects/outbound/seed/sync-project-agency-links.seed';
import { LocalBootstrapState } from '@/server/lilka/database/local-bootstrap-state.service';
import { ProjectSystemOneSettingsSeed } from '@/server/lilka/projects/outbound/seed/project-system-one-settings.seed';

describe('LilkaBootstrapOrchestrator', () => {
  it('repairs the project schema before orphan repair and listening', async () => {
    const calls: string[] = [];
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      {
        get: (token: unknown) => ({
          runBootstrap: mock(async () => {
            if (token === ProjectSystemOneSettingsSeed) calls.push('project-schema');
            if (token === HookDefinitionDecisionPreludeSeed) calls.push('hook-schema');
            if (token === SyncProjectAgencyLinksSeed) calls.push('agency-links');
          }),
        }),
      } as never,
      { runAll: mock(async () => calls.push('post-listen')) } as never,
      { runBootstrap: mock(async () => calls.push('orphans')) } as never,
      { syncRuntime: mock(async () => calls.push('runtime')) } as never,
      { sync: mock(async () => undefined) } as never,
      state,
    );

    await orchestrator.onApplicationBootstrap();

    expect(calls).toEqual(['project-schema', 'hook-schema', 'agency-links', 'orphans']);
    expect(state.isComplete()).toBe(false);

    await orchestrator.runDeferredBootstrap();
    expect(calls).toEqual(['project-schema', 'hook-schema', 'agency-links', 'orphans', 'post-listen', 'runtime']);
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
      { syncRuntime: async () => undefined } as never,
      { sync: async () => undefined } as never,
      state,
    );

    await expect(orchestrator.onApplicationBootstrap()).rejects.toThrow('seed failed');
    expect(postListen).not.toHaveBeenCalled();
    expect(state.isComplete()).toBe(false);
  });
});
