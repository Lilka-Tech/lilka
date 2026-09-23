import { describe, expect, it, mock } from 'bun:test';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

describe('FireEventTriggerUseCase lifecycle', () => {
  it('runs an explicitly active trigger without a hidden legacy behavior gate', async () => {
    const createAgentTask = mock(async () => [{ id: 'task-1' }, null]);
    const useCase = new FireEventTriggerUseCase(
      { info() {}, warn() {}, error() {} } as never,
      {
        findByProjectAndType: async () => [
          { id: 'trigger-1', projectId: 'project-1', type: TriggerType.AGENT_RESPONSE_COMPLETE, agentId: 'agent-1', isActive: true },
        ],
      } as never,
      { createAgentTask, executeSafely() {} } as never,
      { assertRunnable: async () => undefined } as never,
      { execute: async (_event: unknown, dispatch: () => Promise<void>) => dispatch() } as never,
    );
    await useCase.execute({ type: TriggerType.AGENT_RESPONSE_COMPLETE, projectId: 'project-1' });
    expect(createAgentTask).toHaveBeenCalledTimes(1);
  });
});
