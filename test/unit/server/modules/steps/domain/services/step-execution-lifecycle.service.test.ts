import { describe, expect, it } from 'bun:test';
import { StepExecutionLifecycleService } from '@/server/modules/steps/domain/services/step-execution-lifecycle.service';
import { StepStartedEvent, StepCompletedEvent } from '@/server/modules/steps/domain/events/step-lifecycle.event';

describe('StepExecutionLifecycleService', () => {
  it('emits step.started and step.completed events', async () => {
    const events: any[] = [];
    const service = new StepExecutionLifecycleService(
      {
        createExecution: async () => ({}),
      } as any,
      {
        emit: (name: string, payload: any) => {
          events.push({ name, payload });
          return true;
        },
      } as any,
    );

    const step = { id: 'step-1', name: 'Entrypoint', agency: { id: 'agency-1' } } as any;

    service.publishStepStart(step, 'task-1');
    service.publishStepDone(step, 'task-1', 'output');

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      name: 'step.started',
      payload: new StepStartedEvent('step-1', 'Entrypoint', 'task-1'),
    });
    expect(events[1]).toEqual({
      name: 'step.completed',
      payload: new StepCompletedEvent('step-1', 'Entrypoint', 'task-1', 'agency-1', 'output'),
    });
  });

  it('skips events when taskId is undefined', () => {
    const events: any[] = [];
    const service = new StepExecutionLifecycleService(
      { createExecution: async () => ({}) } as any,
      { emit: (name: string, payload: any) => { events.push({ name, payload }); return true; } } as any,
    );

    const step = { id: 'step-1', name: 'Entrypoint', agency: { id: 'agency-1' } } as any;

    service.publishStepStart(step, undefined);
    service.publishStepDone(step, undefined, 'output');

    expect(events).toHaveLength(0);
  });

  it('persists step execution payloads', async () => {
    const payloads: any[] = [];
    const service = new StepExecutionLifecycleService(
      {
        createExecution: async (payload: any) => {
          payloads.push(payload);
          return {};
        },
      } as any,
      { emit: () => true } as any,
    );

    await service.persistStepExecution({ id: 'step-1' } as any, 'input', 'output', 'task-1');

    expect(payloads).toEqual([
      {
        type: 'step',
        stepId: 'step-1',
        input: 'input',
        output: 'output',
        taskId: 'task-1',
      },
    ]);
  });
});
