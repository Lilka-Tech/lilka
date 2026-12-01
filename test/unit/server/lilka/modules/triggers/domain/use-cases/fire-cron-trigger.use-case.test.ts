import { describe, expect, it, mock } from 'bun:test';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

function buildUseCase(
  overrides: {
    trigger?: Record<string, unknown> | null;
    conversation?: Record<string, unknown> | null;
    resumeResult?: [Record<string, unknown> | null, Error | null];
    behaviorKey?: string;
    behaviorEnabled?: boolean;
  } = {},
) {
  const changeTriggerStatus = mock(async () => {});
  const conversationResume = {
    start: mock(async () => overrides.resumeResult ?? [{ runId: 'run-1' }, null]),
  };
  const createAgencyTask = mock(async () => [{ id: 'task-1' }, null]);
  const executeSafely = mock(() => {});

  const useCase = new FireCronTriggerUseCase(
    loggerStub,
    {
      claimOneShot: async () => true,
      findRunnableById: async () =>
        overrides.trigger === null
          ? null
          : {
              id: 'trigger-1',
              projectId: 'project-1',
              type: TriggerType.CRON,
              agencyId: 'agency-1',
              isActive: true,
              conversationId: null,
              resumePrompt: null,
              agentId: null,
              runOnce: false,
              name: 'Cron trigger',
              cronExpression: '0 9 * * *',
              ...overrides.trigger,
            },
    } as any,
    { createAgencyTask, executeSafely } as any,
    conversationResume as any,
    {
      execute: async () => overrides.conversation ?? null,
    } as any,
    {
      get: mock((token) => {
        if (token === ChangeTriggerStatusUseCase) return { execute: changeTriggerStatus };
        throw new Error(`Unexpected moduleRef token: ${String(token)}`);
      }),
    } as any,
    { assertRunnable: async () => {} } as any,
    undefined,
    undefined,
    new StableAgentLifecycle({ emit: async () => {} }),
  );

  return { useCase, createAgencyTask, executeSafely, conversationResume, changeTriggerStatus };
}

describe('FireCronTriggerUseCase', () => {
  it('does not dispatch an unknown cron subscriber as an ordinary task', async () => {
    const { useCase, createAgencyTask } = buildUseCase({ trigger: null });

    await useCase.handle({ subscriberId: 'unknown-hook', cronExpression: '0 9 * * *' });
    expect(createAgencyTask).not.toHaveBeenCalled();
  });

  it('creates and executes a task for an active cron trigger', async () => {
    const { useCase, createAgencyTask, executeSafely } = buildUseCase();

    await useCase.handle({
      subscriberId: 'trigger-1',
      cronExpression: '0 9 * * *',
    });

    expect(createAgencyTask).toHaveBeenCalledWith(
      'agency-1',
      'Cron trigger fired: 0 9 * * *',
      expect.objectContaining({
        projectId: 'project-1',
        triggerExecution: expect.objectContaining({ triggerId: 'trigger-1', type: TriggerType.CRON, projectId: 'project-1' }),
      }),
    );
    expect(executeSafely).toHaveBeenCalledWith('task-1');
  });

  it('skips inactive or non cron triggers', async () => {
    const { useCase, createAgencyTask } = buildUseCase({ trigger: null });

    await useCase.handle({
      subscriberId: 'missing',
      cronExpression: '0 9 * * *',
    });

    expect(createAgencyTask).not.toHaveBeenCalled();
  });

  it('does not consult removed Behavior state before running a trigger', async () => {
    const { useCase, createAgencyTask } = buildUseCase({ behaviorKey: 'memory-extraction', behaviorEnabled: false });
    await useCase.handle({ subscriberId: 'trigger-1', cronExpression: '0 9 * * *' });
    expect(createAgencyTask).toHaveBeenCalledTimes(1);
  });

  it('resumes conversation when trigger has conversationId', async () => {
    const { useCase, createAgencyTask, conversationResume, changeTriggerStatus } = buildUseCase({
      trigger: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        resumePrompt: 'Wake up and continue',
        runOnce: true,
        agencyId: null,
      },
    });

    await useCase.handle({
      subscriberId: 'trigger-1',
      cronExpression: '30 10 3 7 *',
    });

    expect(conversationResume.start).toHaveBeenCalledWith({
      conversationId: 'conv-1',
      agentId: 'agent-1',
      userPrompt: 'Wake up and continue',
      lifecycleTrigger: 'schedule',
    });
    expect(changeTriggerStatus).toHaveBeenCalledWith('project-1', 'trigger-1', false);
    expect(createAgencyTask).not.toHaveBeenCalled();
  });

  it('uses default resume prompt and resolves agent from conversation', async () => {
    const { useCase, conversationResume } = buildUseCase({
      trigger: {
        conversationId: 'conv-2',
        agentId: null,
        resumePrompt: null,
        runOnce: false,
        agencyId: null,
      },
      conversation: {
        id: 'conv-2',
        kind: ConversationKind.AGENT,
        targetId: 'agent-from-conv',
      },
    });

    await useCase.handle({
      subscriberId: 'trigger-1',
      cronExpression: '30 10 3 7 *',
    });

    expect(conversationResume.start).toHaveBeenCalledWith({
      conversationId: 'conv-2',
      agentId: 'agent-from-conv',
      userPrompt: 'Continue where you left off.',
      lifecycleTrigger: 'schedule',
    });
  });
});

it('records durable dispatch failure without requiring a task or preserving provider error text', async () => {
  const { useCase } = buildUseCase();
  const repository = (useCase as any).triggerRepository;
  repository.beginAttempt = mock(async () => {});
  repository.finishAttempt = mock(async () => {});
  (useCase as any).triggerScopePolicy.assertRunnable = async () => {
    throw new Error('private target detail');
  };
  await useCase.handle({ subscriberId: 'trigger-1', cronExpression: '* * * * *' });
  expect(repository.beginAttempt).toHaveBeenCalledTimes(1);
  expect(repository.finishAttempt.mock.calls[0][1]).toBe('failed');
  expect(repository.finishAttempt.mock.calls[0][2]).toEqual({ errorCode: 'TRIGGER_TARGET_OUT_OF_SCOPE' });
  expect(JSON.stringify(repository.finishAttempt.mock.calls)).not.toContain('private target detail');
});

it('runs personal history cron attempts without requiring a project or ordinary task', async () => {
  const { useCase, createAgencyTask } = buildUseCase({ trigger: { projectId: null, historySettingId: 'history-personal-1' } });
  const repository = (useCase as any).triggerRepository;
  repository.beginAttempt = mock(async (_id: string, trigger: { projectId: string | null }) => {
    expect(trigger.projectId).toBeNull();
  });
  repository.finishAttempt = mock(async () => {});
  const fire = mock(async () => {});
  (useCase as any).moduleRef.get = () => ({ fire });
  await useCase.handle({ subscriberId: 'trigger-1', cronExpression: '* * * * *' });
  expect(fire).toHaveBeenCalledTimes(1);
  expect(createAgencyTask).not.toHaveBeenCalled();
  expect(repository.beginAttempt).toHaveBeenCalledTimes(1);
});
