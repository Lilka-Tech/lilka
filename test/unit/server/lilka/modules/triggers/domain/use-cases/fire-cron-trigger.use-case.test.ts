import { describe, expect, it, mock } from 'bun:test';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { behaviorHookCronSubscriberId } from '@/shared/helpers/cron-schedule.helper';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

function buildUseCase(
  overrides: {
    trigger?: Record<string, unknown> | null;
    conversation?: Record<string, unknown> | null;
    resumeResult?: [Record<string, unknown> | null, Error | null];
    behaviorKey?: string;
    behaviorEnabled?: boolean;
    behaviorHookCron?: { handleTick: (event: { subscriberId: string; cronExpression: string }) => Promise<void> };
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
    { findOne: async () => (overrides.behaviorKey ? { behaviorKey: overrides.behaviorKey } : null) } as any,
    { resolve: async () => ({ enabled: overrides.behaviorEnabled ?? true }) } as any,
    overrides.behaviorHookCron as any,
  );

  return { useCase, createAgencyTask, executeSafely, conversationResume, changeTriggerStatus };
}

describe('FireCronTriggerUseCase', () => {
  it('delegates behavior hook cron ticks to BehaviorHookCronService', async () => {
    const handleTick = mock(async () => {});
    const { useCase, createAgencyTask } = buildUseCase({ behaviorHookCron: { handleTick } });

    await useCase.handle({
      subscriberId: behaviorHookCronSubscriberId('hook-1'),
      cronExpression: '0 9 * * *',
    });

    expect(handleTick).toHaveBeenCalledWith({
      subscriberId: behaviorHookCronSubscriberId('hook-1'),
      cronExpression: '0 9 * * *',
    });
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

  it('does not run a disabled Memory Extraction behavior', async () => {
    const { useCase, createAgencyTask } = buildUseCase({ behaviorKey: 'memory-extraction', behaviorEnabled: false });
    await useCase.handle({ subscriberId: 'trigger-1', cronExpression: '0 9 * * *' });
    expect(createAgencyTask).not.toHaveBeenCalled();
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
    });
  });
});
