import { describe, expect, it } from 'bun:test';
import {
  buildCardForStep,
  buildColumns,
  findAgencyConversationByTaskId,
  pickTaskColumnStepId,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

const steps = [
  { id: 'step-1', name: 'Draft', order: 1, agentId: null },
  { id: 'step-2', name: 'Review', order: 2, agentId: null },
  { id: 'step-3', name: 'Publish', order: 3, agentId: null },
] as const;

function makeTask(overrides: Partial<TaskLike> = {}): TaskLike {
  return {
    id: 'task-1',
    status: 'running',
    input: 'hello',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('execution-helpers kanban placement', () => {
  it('keeps cancelled tasks out of workflow columns', () => {
    const columns = buildColumns([makeTask({ status: 'cancelled', stepId: 'step-1' })], [...steps], new Map(), 'Agency');
    expect(columns.every((column) => column.executions.length === 0)).toBe(true);
  });

  it('places running tasks on the next pending step after completed executions', () => {
    const fourSteps = [...steps, { id: 'step-4', name: 'Ship', order: 4, agentId: null }] as const;

    const task = makeTask({
      stepExecutions: [
        { stepId: 'step-1', stepName: 'Draft', status: 'completed', input: 'a', completedAt: '2026-01-01T00:00:01.000Z' },
        { stepId: 'step-2', stepName: 'Review', status: 'completed', input: 'b', completedAt: '2026-01-01T00:00:02.000Z' },
        { stepId: 'step-3', stepName: 'Publish', status: 'completed', input: 'c', completedAt: '2026-01-01T00:00:03.000Z' },
      ],
    });

    expect(pickTaskColumnStepId(task, [...fourSteps])).toBe('step-4');
  });

  it('shows running card status when task is live but step record is completed', () => {
    const task = makeTask({
      stepExecutions: [{ stepId: 'step-3', stepName: 'Publish', status: 'completed', input: 'c', completedAt: '2026-01-01T00:00:03.000Z' }],
    });

    const card = buildCardForStep(task, steps[2], undefined, 'Agency');
    expect(card.status).toBe('running');
  });

  it('keeps failed step placement priority', () => {
    const task = makeTask({
      status: 'failed',
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'failed', input: 'b', completedAt: '2026-01-01T00:00:02.000Z' }],
    });

    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-2');
  });

  it('places pending tasks with startStepId on the intended starting step', () => {
    const task = makeTask({
      status: 'pending',
      startStepId: 'step-3',
      stepExecutions: [],
      completedStepIds: [],
    });

    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-3');
  });
});

describe('resolveLinkedTaskForConversation', () => {
  it('returns stub task when linkedTaskId is set but kanban list is still loading', async () => {
    const { resolveLinkedTaskForConversation } = await import('@/client/lilka/features/console/views/AgenciesView/execution-helpers');
    const resolved = resolveLinkedTaskForConversation({ linkedTaskId: 'task-linked', title: 'Minha task' }, [], 'Agência');
    expect(resolved?.id).toBe('task-linked');
  });

  it('matches tasks by truncated conversation title prefix', async () => {
    const { resolveLinkedTaskForConversation } = await import('@/client/lilka/features/console/views/AgenciesView/execution-helpers');
    const tasks = [
      makeTask({
        id: 'task-match',
        input: 'Essa é uma tarefa de teste, caso você seja o agente executor, envie para o validador',
      }),
    ];
    const resolved = resolveLinkedTaskForConversation({ title: 'Essa é uma tarefa de teste, caso você seja o agente exe...' }, tasks, 'Agência');
    expect(resolved?.id).toBe('task-match');
  });
});

describe('findAgencyConversationByTaskId', () => {
  it('finds agency conversation by linked task id', () => {
    const conversations = [
      { id: 'conv-1', kind: 'agent', linkedTaskId: null },
      { id: 'conv-2', kind: 'agency', linkedTaskId: 'task-abc' },
    ];
    expect(findAgencyConversationByTaskId(conversations, 'task-abc')?.id).toBe('conv-2');
    expect(findAgencyConversationByTaskId(conversations, 'missing')).toBeNull();
  });
});
