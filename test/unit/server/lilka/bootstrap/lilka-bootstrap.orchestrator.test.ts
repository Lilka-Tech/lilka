import { describe, expect, it, mock } from 'bun:test';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { LocalBootstrapState } from '@/server/lilka/database/local-bootstrap-state.service';
import { DeterministicHooksMigrationSeed } from '@/server/lilka/hooks/outbound/migration/deterministic-hooks-migration.seed';
import { HookDefinitionDecisionPreludeSeed } from '@/server/lilka/hooks/outbound/migration/hook-definition-decision-prelude.seed';
import { ProjectSystemOneSettingsSeed } from '@/server/lilka/projects/outbound/seed/project-system-one-settings.seed';
import { SyncProjectAgencyLinksSeed } from '@/server/lilka/projects/outbound/seed/sync-project-agency-links.seed';
import { CoreSkillsSeed } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';

describe('LilkaBootstrapOrchestrator', () => {
  it('repairs the project schema before orphan repair and listening', async () => {
    const calls: string[] = [];
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      {
        get: (token: unknown) => ({
          runBootstrap: mock(async () => {
            if (token === CoreSkillsSeed) calls.push('core-skills');
            if (token === ProjectSystemOneSettingsSeed) calls.push('project-schema');
            if (token === HookDefinitionDecisionPreludeSeed) calls.push('hook-schema');
            if (token === DeterministicHooksMigrationSeed) calls.push('deterministic-hooks');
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

    expect(calls).toEqual(['project-schema', 'hook-schema', 'deterministic-hooks', 'agency-links', 'core-skills', 'orphans']);
    expect(state.isComplete()).toBe(false);

    await orchestrator.runDeferredBootstrap();
    expect(calls).toEqual([
      'project-schema',
      'hook-schema',
      'deterministic-hooks',
      'agency-links',
      'core-skills',
      'orphans',
      'post-listen',
      'runtime',
      'orphans',
    ]);
    expect(state.isComplete()).toBe(true);
  });

  it('stays unready until the final tool bootstrap settles', async () => {
    const state = new LocalBootstrapState();
    let finishTools = () => {};
    let toolsStarted = () => {};
    const started = new Promise<void>((resolve) => {
      toolsStarted = resolve;
    });
    const toolGate = new Promise<void>((resolve) => {
      finishTools = resolve;
    });
    const orchestrator = new LilkaBootstrapOrchestrator(
      {
        get: (token: unknown) => ({
          runBootstrap: async () => {
            if (token === ToolBootstrapService) {
              toolsStarted();
              await toolGate;
            }
          },
        }),
      } as never,
      { runAll: async () => undefined } as never,
      { runBootstrap: async () => undefined } as never,
      { syncRuntime: async () => undefined } as never,
      undefined,
      state,
    );
    const pending = orchestrator.runDeferredBootstrap();
    await started;
    expect(state.isComplete()).toBe(false);
    finishTools();
    await pending;
    expect(state.isComplete()).toBe(true);
  });

  it('keeps readiness false when the final tool bootstrap fails', async () => {
    const state = new LocalBootstrapState();
    const orchestrator = new LilkaBootstrapOrchestrator(
      {
        get: (token: unknown) => ({
          runBootstrap: async () => {
            if (token === ToolBootstrapService) throw new Error('tool bootstrap failed');
          },
        }),
      } as never,
      { runAll: async () => undefined } as never,
      { runBootstrap: async () => undefined } as never,
      { syncRuntime: async () => undefined } as never,
      undefined,
      state,
    );
    await expect(orchestrator.runDeferredBootstrap()).rejects.toThrow('tool bootstrap failed');
    expect(state.isComplete()).toBe(false);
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
