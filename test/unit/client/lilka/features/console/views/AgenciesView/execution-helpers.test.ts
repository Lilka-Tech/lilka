import { describe, expect, it } from 'bun:test';
import {
  buildCardForStep,
  buildColumns,
  findAgencyConversationByTaskId,
  groupStepExecutionVisits,
  pickTaskColumnStepId,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { TaskIntegrationInfo } from '@/client/lilka/features/task-workflow/utils/taskIntegration';
import { INTEGRATED_KANBAN_COLUMN_STEP_ID } from '@/client/lilka/features/task-workflow/utils/taskIntegration';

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
  it('places cancelled tasks in the system failure step', () => {
    const terminalSteps = [...steps, { id: 'step-fail', name: 'Falha', order: 999, agentId: null, stepKind: 'fail' }] as const;
    const columns = buildColumns([makeTask({ status: 'cancelled', stepId: 'step-1' })], [...terminalSteps], new Map(), 'Agency');
    expect(columns.find((column) => column.stepId === 'step-fail')?.executions.map((card) => card.taskId)).toEqual(['task-1']);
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
    expect(buildCardForStep(task, steps[2], undefined, 'Agency').status).toBe('running');
  });

  it('marks completed tasks as done in their current column card', () => {
    const finalSteps = [...steps, { id: 'step-final', name: 'Finalizado', order: 4, agentId: null, stepKind: 'final' }] as const;
    const task = makeTask({ status: 'completed', stepExecutions: [] });
    expect(buildCardForStep(task, finalSteps[3], undefined, 'Agency', [...finalSteps]).status).toBe('done');
  });

  it('keeps failed step placement priority', () => {
    const task = makeTask({
      status: 'failed',
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'failed', input: 'b', completedAt: '2026-01-01T00:00:02.000Z' }],
    });
    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-2');
  });

  it('places pending tasks with startStepId on the intended starting step', () => {
    expect(pickTaskColumnStepId(makeTask({ status: 'pending', startStepId: 'step-3', stepExecutions: [], completedStepIds: [] }), [...steps])).toBe('step-3');
  });

  it('appends an Integrado column and moves integrated completed tasks there', () => {
    const finalSteps = [...steps, { id: 'step-final', name: 'Finalizado', order: 4, agentId: null, stepKind: 'final' }] as const;
    const integration = new Map<string, TaskIntegrationInfo>([
      ['task-integrated', { scopeId: 'scope-1', integrated: true, pendingFeedback: false, canIntegrate: false }],
      ['task-pending-integration', { scopeId: 'scope-2', integrated: false, pendingFeedback: false, canIntegrate: true }],
    ]);

    const columns = buildColumns(
      [makeTask({ id: 'task-integrated', status: 'completed' }), makeTask({ id: 'task-pending-integration', status: 'completed' })],
      [...finalSteps],
      new Map(),
      'Agency',
      integration,
    );

    expect(columns.at(-1)?.stepId).toBe(INTEGRATED_KANBAN_COLUMN_STEP_ID);
    expect(columns.at(-1)?.stepName).toBe('Integrado');
    expect(columns.at(-1)?.executions.map((card) => card.taskId)).toEqual(['task-integrated']);

    const finalizado = columns.find((column) => column.stepName === 'Finalizado');
    expect(finalizado?.executions.map((card) => card.taskId)).toEqual(['task-pending-integration']);
    expect(finalizado?.executions[0]?.integration?.canIntegrate).toBe(true);
    expect(pickTaskColumnStepId(makeTask({ id: 'task-integrated', status: 'completed' }), [...finalSteps], integration.get('task-integrated'))).toBe(
      INTEGRATED_KANBAN_COLUMN_STEP_ID,
    );
  });

  it('groups spawned step tasks under the root card and hides child cards from other columns', () => {
    const finalSteps = [...steps, { id: 'step-final', name: 'Finalizado', order: 4, agentId: null, stepKind: 'final' }] as const;
    const root = makeTask({ id: 'root-task', status: 'completed', input: 'Task raiz' });
    const child = makeTask({
      id: 'child-task',
      status: 'running',
      input: 'Task criada no step',
      spawnedByTaskId: 'root-task',
      stepExecutions: [{ stepId: 'step-1', stepName: 'Draft', status: 'running', input: 'child' }],
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const standalone = makeTask({ id: 'chat-task', status: 'completed', input: 'Task do chat', createdAt: '2026-01-03T00:00:00.000Z' });

    const columns = buildColumns([root, child, standalone], [...finalSteps], new Map(), 'Agency');
    const finalizado = columns.find((column) => column.stepName === 'Finalizado');
    const draft = columns.find((column) => column.stepName === 'Draft');

    expect(draft?.executions.some((card) => card.taskId === 'child-task')).toBe(false);
    expect(finalizado?.executions.map((card) => card.taskId)).toEqual(['chat-task', 'root-task']);
    const groupedCard = finalizado?.executions.find((card) => card.taskId === 'root-task');
    expect(groupedCard?.groupMembers?.map((member) => member.taskId)).toEqual(['child-task']);
  });
});

describe('resolveLinkedTaskForConversation', () => {
  it('returns stub task when linkedTaskId is set but kanban list is still loading', async () => {
    const { resolveLinkedTaskForConversation } = await import('@/client/lilka/features/console/views/AgenciesView/execution-helpers');
    expect(resolveLinkedTaskForConversation({ linkedTaskId: 'task-linked', title: 'Minha task' }, [], 'Agência')?.id).toBe('task-linked');
  });

  it('matches tasks by truncated conversation title prefix', async () => {
    const { resolveLinkedTaskForConversation } = await import('@/client/lilka/features/console/views/AgenciesView/execution-helpers');
    const tasks = [makeTask({ id: 'task-match', input: 'Essa é uma tarefa de teste, caso você seja o agente executor, envie para o validador' })];
    expect(resolveLinkedTaskForConversation({ title: 'Essa é uma tarefa de teste, caso você seja o agente exe...' }, tasks, 'Agência')?.id).toBe('task-match');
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

describe('groupStepExecutionVisits', () => {
  it('groups adjacent retries but preserves a later return to the same step as a new visit', () => {
    const record = (stepId: string, attempt: number, startedAt: string, visitId?: string) => ({
      visitId,
      stepId,
      stepName: stepId,
      input: 'input',
      status: 'completed' as const,
      attempt,
      startedAt,
    });

    const visits = groupStepExecutionVisits([
      record('draft', 1, '2026-01-01T00:00:01.000Z', 'visit-draft-1'),
      record('draft', 2, '2026-01-01T00:00:02.000Z', 'visit-draft-1'),
      record('review', 1, '2026-01-01T00:00:03.000Z'),
      record('draft', 3, '2026-01-01T00:00:04.000Z'),
    ]);

    expect(visits.map((visit) => [visit.stepId, visit.attempts.map((attempt) => attempt.attempt)])).toEqual([
      ['draft', [1, 2]],
      ['review', [1]],
      ['draft', [3]],
    ]);
  });

  it('preserves insertion order and does not merge ambiguous adjacent legacy executions', () => {
    const visits = groupStepExecutionVisits([
      { stepId: 'a', stepName: 'A', input: '', status: 'completed', startedAt: 'invalid' },
      { stepId: 'a', stepName: 'A', input: '', status: 'running' },
      { stepId: 'b', stepName: 'B', input: '', status: 'completed' },
    ]);

    expect(visits.map((visit) => visit.stepId)).toEqual(['a', 'a', 'b']);
    expect(visits.every((visit) => visit.ambiguousLegacyVisit)).toBe(true);
  });

  it('does not merge consecutive self-loop visits when each has an explicit identity', () => {
    const visits = groupStepExecutionVisits([
      { visitId: 'visit-1', stepId: 'a', stepName: 'A', input: 'first', status: 'completed', attempt: 1 },
      { visitId: 'visit-2', stepId: 'a', stepName: 'A', input: 'loop', status: 'completed', attempt: 2 },
    ]);

    expect(visits).toHaveLength(2);
    expect(visits.map((visit) => visit.visitId)).toEqual(['visit-1', 'visit-2']);
  });
});
