import { describe, expect, it, mock } from 'bun:test';
import { buildOneShotCronFromDelay, ScheduleTools } from '@/server/lilka/tools/outbound/tools/lilka/schedule.tools';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const CONVERSATION_ID = '550e8400-e29b-41d4-a716-446655440010';
const AGENT_ID = '550e8400-e29b-41d4-a716-446655440011';
const TRIGGER_ID = '550e8400-e29b-41d4-a716-446655440012';

function createScheduleTools() {
  const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
  const registry = {
    register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => {
      registeredTools.set(name, definition);
    }),
  };
  const createTriggerUseCase = {
    execute: mock(async (data: Record<string, unknown>) => ({ id: TRIGGER_ID, ...data })),
  };
  const queryTriggersUseCase = {
    execute: mock(async () => []),
  };
  const changeTriggerStatusUseCase = {
    execute: mock(async () => undefined),
  };

  const tools = new ScheduleTools(registry as any, createTriggerUseCase as any, queryTriggersUseCase as any, changeTriggerStatusUseCase as any);
  tools.registerAll();

  return { registeredTools, createTriggerUseCase };
}

describe('buildOneShotCronFromDelay', () => {
  it('builds a valid cron expression for a future delay', () => {
    const result = buildOneShotCronFromDelay(60, 'UTC');
    expect(result.cronExpression.split(' ')).toHaveLength(6);
    expect(result.scheduledAt).toBeTruthy();
    expect(result.timezone).toBe('UTC');
  });

  it('rejects non-positive delay', () => {
    expect(() => buildOneShotCronFromDelay(0)).toThrow('delayMinutes must be a positive number');
  });
});

describe('ScheduleTools.schedule_sleep', () => {
  it('creates a one-shot cron trigger for the current conversation', async () => {
    const { registeredTools, createTriggerUseCase } = createScheduleTools();

    const result = await registeredTools.get('schedule_sleep')!.execute({
      delayMinutes: 15,
      __activeConversationId: CONVERSATION_ID,
      __activeAgentId: AGENT_ID,
      __activeProjectId: 'project-1',
      resumePrompt: 'Pick up the task',
    });

    expect(createTriggerUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: TriggerType.CRON,
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        resumePrompt: 'Pick up the task',
        runOnce: true,
        isActive: true,
      }),
    );
    expect(result).toMatchObject({
      success: true,
      entity: 'trigger',
      action: 'scheduled',
      id: TRIGGER_ID,
    });
  });

  it('fails without conversation context', async () => {
    const { registeredTools } = createScheduleTools();

    const result = await registeredTools.get('schedule_sleep')!.execute({
      delayMinutes: 5,
      __activeAgentId: AGENT_ID,
    });

    expect(result).toMatchObject({
      success: false,
      code: 'SCHEDULE_SLEEP_NO_CONVERSATION',
    });
  });
});

describe('ScheduleTools.list_pending_sleeps', () => {
  it('filters one-shot conversation sleep triggers', async () => {
    const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
    const registry = {
      register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => registeredTools.set(name, definition)),
    };
    const queryTriggersUseCase = {
      execute: mock(async () => [
        {
          id: TRIGGER_ID,
          type: TriggerType.CRON,
          name: 'Sleep',
          runOnce: true,
          conversationId: CONVERSATION_ID,
          agentId: AGENT_ID,
          cronExpression: '30 14 3 7 *',
          timezone: 'UTC',
          resumePrompt: 'Resume',
          isActive: true,
        },
        {
          id: 'other',
          type: TriggerType.CRON,
          name: 'Recurring',
          runOnce: false,
          conversationId: null,
          isActive: true,
        },
      ]),
    };

    const tools = new ScheduleTools(
      registry as any,
      { execute: mock(async () => ({})) } as any,
      queryTriggersUseCase as any,
      { execute: mock(async () => undefined) } as any,
    );
    tools.registerAll();

    const result = await registeredTools.get('list_pending_sleeps')!.execute({ conversationId: CONVERSATION_ID, __activeProjectId: 'project-1' });

    expect(result).toMatchObject({
      success: true,
      entity: 'sleep_triggers',
      action: 'listed',
      count: 1,
    });
  });
});

describe('ScheduleTools.cancel_scheduled_sleep', () => {
  it('cancels by trigger id', async () => {
    const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
    const registry = {
      register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => registeredTools.set(name, definition)),
    };
    const changeTriggerStatusUseCase = { execute: mock(async () => undefined) };

    const tools = new ScheduleTools(
      registry as any,
      { execute: mock(async () => ({})) } as any,
      { execute: mock(async () => []) } as any,
      changeTriggerStatusUseCase as any,
    );
    tools.registerAll();

    const result = await registeredTools.get('cancel_scheduled_sleep')!.execute({ triggerId: TRIGGER_ID, __activeProjectId: 'project-1' });

    expect(changeTriggerStatusUseCase.execute).toHaveBeenCalledWith('project-1', TRIGGER_ID, false);
    expect(result).toMatchObject({ success: true, entity: 'sleep_trigger', action: 'cancelled', id: TRIGGER_ID });
  });
});
