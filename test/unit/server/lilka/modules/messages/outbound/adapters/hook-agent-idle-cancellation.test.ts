import { describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';

describe('idle review Agent Action cancellation', () => {
  for (const stage of ['already-cancelled', 'target-lookup', 'memory-lookup']) {
    it(`does not start a child generation when activity cancels during ${stage}`, async () => {
      const controller = new AbortController();
      const target = randomUUID();
      const project = randomUUID();
      const id = randomUUID();
      const executeChild = mock(() => {
        throw new Error('CHILD_MUST_NOT_START');
      });
      const find = mock(async () => {
        if (stage === 'target-lookup') controller.abort();
        return { id: target, scopeProjectId: project };
      });
      const memories = {
        buildContext: mock(async () => {
          if (stage === 'memory-lookup') controller.abort();
          return {};
        }),
      };
      const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        dataSource: { getRepository: () => ({ findOneBy: find }) },
        moduleRef: { get: () => ({ execute: executeChild }) },
        memories,
      }) as HookLifecycleActionExecutor;
      if (stage === 'already-cancelled') controller.abort();
      await expect(
        executor.execute(
          {
            id,
            applicable: true,
            expression: 'always',
            failurePolicy: { kind: 'stop' },
            config: {
              id,
              kind: 'agent',
              enabled: true,
              order: 0,
              condition: null,
              agent: { type: 'agent', id: target },
              inputTemplate: 'Review procedures',
              engineSource: 'conversation',
              memoryScope: 'project',
              timeoutMs: 1000,
            },
          },
          {
            boundary: 'run',
            phase: 'after',
            operationId: 'idle-review',
            planRevision: 0,
            signal: controller.signal,
          },
          { user: randomUUID(), project, agent: randomUUID() },
          {},
        ),
      ).rejects.toThrow('HOOK_AGENT_ACTION_CANCELLED');
      expect(executeChild).not.toHaveBeenCalled();
      if (stage === 'already-cancelled') expect(find).not.toHaveBeenCalled();
    });
  }
});
