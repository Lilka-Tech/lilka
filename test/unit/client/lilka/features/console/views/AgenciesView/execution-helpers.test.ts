import { describe, expect, it } from 'bun:test';
import {
  buildCardForStep,
  buildColumns,
  findAgencyConversationByTaskId,
  groupStepExecutionVisits,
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
  it('places cancelled tasks in the system failure step', () => {
    const terminalSteps = [...steps, { id: 'step-fail', name: 'Falha', order: 999, agentId: null, stepKind: 'fail' }] as const;
    const columns = buildColumns([makeTask({ status: 'cancelled', stepId: 'step-1' })], [...terminalSteps], new Map(), 'Agency');
    expect(columns.find((column) => column.stepId === 'step-fail')?.executions.map((card) => card.taskId)).toEqual(['task-1']);
  });

  it('lists every task assigned to a step column', () => {
    const tasks = Array.from({ length: 5 }, (_, index) =>
      makeTask({
        id: `task-${index}`,
        createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
        stepId: 'step-1',
      }),
    );
    const columns = buildColumns(tasks, [...steps], new Map(), 'Agency');
    const stepColumn = columns.find((column) => column.stepId === 'step-1');
    expect(stepColumn?.executions.length).toBe(5);
    expect(stepColumn?.executions.map((card) => card.taskId)).toEqual(['task-4', 'task-3', 'task-2', 'task-1', 'task-0']);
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

  it('self-heals from stepExecutions when task.stepId is stale (missed live stepId patch)', () => {
    const task = makeTask({
      stepId: 'step-1',
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'b', startedAt: '2026-01-01T00:00:02.000Z' }],
    });
    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-2');
  });

  it('still trusts task.stepId before any stepExecutions exist', () => {
    const task = makeTask({ stepId: 'step-3', stepExecutions: [] });
    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-3');
  });

  it('advances to the next step as soon as the previous one completes, even before its step-start arrives', () => {
    const task = makeTask({
      stepId: 'step-1',
      stepExecutions: [{ stepId: 'step-1', stepName: 'Draft', status: 'completed', input: 'a', completedAt: '2026-01-01T00:00:01.000Z' }],
    });
    expect(pickTaskColumnStepId(task, [...steps])).toBe('step-2');
  });

  it('keeps the task on the sub-agency wrapper while an inner delegated step is running', () => {
    const agencySteps = [
      { id: 'step-executor', name: 'Executor', order: 1, agentId: null },
      { id: 'step-sub', name: 'Novo passo', order: 2, agentId: null },
      { id: 'step-parallel', name: 'Paralelo', order: 3, agentId: null },
    ] as const;
    const task = makeTask({
      agencyId: 'parent-agency',
      stepExecutions: [
        {
          stepId: 'inner-work',
          stepName: 'Teste',
          status: 'running',
          input: 'inside sub-agency',
          startedAt: '2026-01-01T00:00:02.000Z',
          invocationPath: [
            {
              agencyId: 'child-agency',
              agencyName: 'Child',
              wrapperStepId: 'step-sub',
              wrapperStepName: 'Novo passo',
              wrapperVisitId: 'visit-sub',
              wrapperAttempt: 1,
            },
          ],
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...agencySteps], 'parent-agency')).toBe('step-sub');
  });

  it('follows persisted task.stepId after sub-agency wrapper records complete', () => {
    const agencySteps = [
      { id: 'step-executor', name: 'Executor', order: 1, agentId: null },
      { id: 'step-sub', name: 'Novo passo', order: 2, agentId: null },
      { id: 'step-parallel', name: 'Paralelo', order: 3, agentId: null },
    ] as const;
    const task = makeTask({
      agencyId: 'parent-agency',
      stepId: 'step-parallel',
      stepExecutions: [
        { stepId: 'step-executor', stepName: 'Executor', status: 'completed', input: 'a', completedAt: '2026-01-01T00:00:01.000Z' },
        { stepId: 'step-sub', stepName: 'Novo passo', status: 'completed', input: 'b', completedAt: '2026-01-01T00:00:02.000Z' },
        {
          stepId: 'inner-work',
          stepName: 'Teste',
          status: 'completed',
          input: 'inside sub-agency',
          completedAt: '2026-01-01T00:00:02.500Z',
          invocationPath: [
            {
              agencyId: 'child-agency',
              agencyName: 'Child',
              wrapperStepId: 'step-sub',
              wrapperStepName: 'Novo passo',
              wrapperVisitId: 'visit-sub',
              wrapperAttempt: 1,
            },
          ],
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...agencySteps], 'parent-agency')).toBe('step-parallel');
  });

  it('keeps live tasks on the parallel container while branch children are running', () => {
    const parallelSteps = [
      { id: 'step-1', name: 'Draft', order: 1, agentId: null },
      {
        id: 'step-parallel',
        name: 'Parallel review',
        order: 2,
        agentId: null,
        parallelChildren: [
          { id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' },
          { id: 'branch-b', name: 'Branch B', order: 2, agentId: 'agent-b', parentId: 'step-parallel' },
        ],
      },
      { id: 'step-3', name: 'Publish', order: 3, agentId: null },
    ] as const;

    const task = makeTask({
      stepId: 'branch-a',
      stepExecutions: [
        {
          stepId: 'step-parallel',
          stepName: 'Parallel review',
          status: 'completed',
          input: 'fan-out',
          completedAt: '2026-01-01T00:00:02.000Z',
        },
        {
          stepId: 'branch-a',
          stepName: 'Branch A',
          parentStepId: 'step-parallel',
          status: 'running',
          input: 'branch-a',
          startedAt: '2026-01-01T00:00:02.100Z',
        },
        {
          stepId: 'branch-b',
          stepName: 'Branch B',
          parentStepId: 'step-parallel',
          status: 'running',
          input: 'branch-b',
          startedAt: '2026-01-01T00:00:02.200Z',
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...parallelSteps])).toBe('step-parallel');

    const columns = buildColumns([task], [...parallelSteps], new Map(), 'Agency');
    const parallelColumn = columns.find((column) => column.stepId === 'step-parallel');
    expect(parallelColumn?.executions.map((card) => card.taskId)).toEqual(['task-1']);
    expect(columns.find((column) => column.stepId === 'step-3')?.executions).toEqual([]);
  });

  it('places failed parallel branch tasks on the parallel container column', () => {
    const parallelSteps = [
      { id: 'step-1', name: 'Draft', order: 1, agentId: null },
      {
        id: 'step-parallel',
        name: 'Parallel review',
        order: 2,
        agentId: null,
        parallelChildren: [{ id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' }],
      },
      { id: 'step-3', name: 'Publish', order: 3, agentId: null },
    ] as const;

    const task = makeTask({
      status: 'failed',
      stepExecutions: [
        {
          stepId: 'branch-a',
          stepName: 'Branch A',
          parentStepId: 'step-parallel',
          status: 'failed',
          input: 'branch-a',
          completedAt: '2026-01-01T00:00:02.000Z',
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...parallelSteps])).toBe('step-parallel');
  });

  it('keeps live tasks on the parallel container when branch children are returned flat by the API', () => {
    const parallelSteps = [
      { id: 'step-1', name: 'Draft', order: 1, agentId: null },
      {
        id: 'step-parallel',
        name: 'Parallel review',
        order: 2,
        agentId: null,
        parallelChildren: [
          { id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' },
          { id: 'branch-b', name: 'Branch B', order: 2, agentId: 'agent-b', parentId: 'step-parallel' },
        ],
      },
      { id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' },
      { id: 'branch-b', name: 'Branch B', order: 2, agentId: 'agent-b', parentId: 'step-parallel' },
      { id: 'step-3', name: 'Publish', order: 3, agentId: null },
    ] as const;

    const task = makeTask({
      stepId: 'branch-a',
      stepExecutions: [
        {
          stepId: 'step-parallel',
          stepName: 'Parallel review',
          status: 'completed',
          input: 'fan-out',
          completedAt: '2026-01-01T00:00:02.000Z',
        },
        {
          stepId: 'branch-a',
          stepName: 'Branch A',
          parentStepId: 'step-parallel',
          status: 'running',
          input: 'branch-a',
          startedAt: '2026-01-01T00:00:02.100Z',
        },
        {
          stepId: 'branch-b',
          stepName: 'Branch B',
          parentStepId: 'step-parallel',
          status: 'running',
          input: 'branch-b',
          startedAt: '2026-01-01T00:00:02.200Z',
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...parallelSteps])).toBe('step-parallel');

    const columns = buildColumns([task], [...parallelSteps], new Map(), 'Agency');
    expect(columns.map((column) => column.stepId)).toEqual(['step-1', 'step-parallel', 'step-3']);
    expect(columns.find((column) => column.stepId === 'step-parallel')?.executions.map((card) => card.taskId)).toEqual(['task-1']);
    expect(columns.find((column) => column.stepId === 'branch-a')).toBeUndefined();
  });

  it('advances past completed parallel branches on fan-in using the persisted task.stepId', () => {
    const parallelSteps = [
      { id: 'step-1', name: 'Draft', order: 1, agentId: null },
      {
        id: 'step-parallel',
        name: 'Parallel review',
        order: 2,
        agentId: null,
        parallelChildren: [
          { id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' },
          { id: 'branch-b', name: 'Branch B', order: 2, agentId: 'agent-b', parentId: 'step-parallel' },
        ],
      },
      { id: 'branch-a', name: 'Branch A', order: 1, agentId: 'agent-a', parentId: 'step-parallel' },
      { id: 'branch-b', name: 'Branch B', order: 2, agentId: 'agent-b', parentId: 'step-parallel' },
      { id: 'step-3', name: 'Publish', order: 3, agentId: null },
    ] as const;

    const task = makeTask({
      stepId: 'step-3',
      stepExecutions: [
        { stepId: 'step-1', stepName: 'Draft', status: 'completed', input: 'a', completedAt: '2026-01-01T00:00:01.000Z' },
        {
          stepId: 'step-parallel',
          stepName: 'Parallel review',
          status: 'completed',
          input: 'fan-out',
          completedAt: '2026-01-01T00:00:02.000Z',
        },
        {
          stepId: 'branch-a',
          stepName: 'Branch A',
          parentStepId: 'step-parallel',
          status: 'completed',
          input: 'branch-a',
          completedAt: '2026-01-01T00:00:02.100Z',
        },
        {
          stepId: 'branch-b',
          stepName: 'Branch B',
          parentStepId: 'step-parallel',
          status: 'completed',
          input: 'branch-b',
          completedAt: '2026-01-01T00:00:02.200Z',
        },
      ],
    });

    expect(pickTaskColumnStepId(task, [...parallelSteps])).toBe('step-3');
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

  it('places a grouped child task by its live stepExecutions even when its task.stepId is stale', () => {
    const finalSteps = [...steps, { id: 'step-final', name: 'Finalizado', order: 4, agentId: null, stepKind: 'final' }] as const;
    const root = makeTask({ id: 'root-task', status: 'completed', input: 'Task raiz' });
    const child = makeTask({
      id: 'child-task',
      status: 'running',
      input: 'Task criada no step',
      spawnedByTaskId: 'root-task',
      stepId: 'step-1',
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'child', startedAt: '2026-01-02T00:00:01.000Z' }],
      createdAt: '2026-01-02T00:00:00.000Z',
    });

    const columns = buildColumns([root, child], [...finalSteps], new Map(), 'Agency');
    const draft = columns.find((column) => column.stepName === 'Draft');
    const review = columns.find((column) => column.stepName === 'Review');

    expect(draft?.executions.some((card) => card.taskId === 'child-task')).toBe(false);
    expect(review?.executions.some((card) => card.taskId === 'child-task')).toBe(false);
    const finalizado = columns.find((column) => column.stepName === 'Finalizado');
    const groupedCard = finalizado?.executions.find((card) => card.taskId === 'root-task');
    expect(groupedCard?.groupMembers?.[0]?.stepId).toBe('step-2');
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
