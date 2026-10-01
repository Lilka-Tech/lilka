import { describe, expect, it } from 'bun:test';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import type { AcpOrchestrationSession } from '@/server/lilka/messages/outbound/adapters/acp-orchestration.types';

function session(overrides: Partial<AcpOrchestrationSession> = {}): AcpOrchestrationSession {
  return {
    terminalStep: true,
    completionMode: 'task_terminal',
    finalStepId: 'final',
    failStepId: 'fail',
    allowedNextStepIds: ['final', 'fail'],
    stepCatalog: [
      { id: 'final', name: 'Final' },
      { id: 'fail', name: 'Failed' },
    ],
    postTaskComment: async () => ({ success: true }),
    listTaskComments: async () => ({ comments: [], nextCursor: null }),
    ...overrides,
  };
}

describe('ACP orchestration action provider via createActionSurfaceRuntime', () => {
  it('discovers only orchestration when enabled via global plugin registry', async () => {
    const runtime = createActionSurfaceRuntime({
      system: 'system2',
      orchestrationSession: session(),
      userMessages: ['Coordinate'],
      config: { enabledProviders: ['orchestration'] },
      resolveTools: async () => ({}),
    });
    const surface = await runtime.discover();
    expect(surface.actions.map((action) => action.id)).toEqual(['orchestration:discover']);
    expect(surface.observations.map((item) => item.providerId)).toEqual(['orchestration']);
  });

  it('does not register orchestration provider without orchestrationSession', async () => {
    const runtime = createActionSurfaceRuntime({
      system: 'system2',
      userMessages: ['Coordinate'],
      config: { enabledProviders: ['orchestration'] },
      resolveTools: async () => ({}),
    });
    const surface = await runtime.discover();
    expect(surface.actions).toEqual([]);
  });
});
