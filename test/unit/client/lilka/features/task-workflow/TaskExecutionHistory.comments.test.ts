import { describe, expect, it } from 'bun:test';
import {
  buildInterleavedCommentTimeline,
  commentStepGroupKey,
  groupItemsByStep,
  groupSubagencyComments,
} from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory';

const comment = (
  id: string,
  path: Array<{ agencyId: string; agencyName: string; wrapperStepId: string; wrapperStepName: string; wrapperVisitId: string; wrapperAttempt: number }>,
  createdAt = '2026-09-01T21:39:41Z',
  stepId = `step-${id}`,
) => ({
  id,
  stepId,
  attempt: 1,
  authorType: 'agent',
  body: id,
  createdAt,
  kind: 'comment' as const,
  executionScope: { agencyId: path.at(-1)?.agencyId ?? null, stepVisitId: `visit-${id}`, invocationPath: path },
});

const records = [
  { stepId: 'step-root', stepName: 'Executor', agentName: 'Cursor Agent', input: 'task', status: 'completed' as const, attempt: 1 },
  { stepId: 'step-older', stepName: 'Older', agentName: 'Cursor Agent', input: 'task', status: 'completed' as const, attempt: 1 },
  { stepId: 'step-newer', stepName: 'Newer', agentName: 'Cursor Agent', input: 'task', status: 'completed' as const, attempt: 1 },
  { stepId: 'parallel', stepName: 'Paralelo', input: 'shared', status: 'completed' as const, attempt: 1 },
  { stepId: 'task-1', stepName: 'Tarefa 1', parentStepId: 'parallel', agentName: 'Agent A', input: 'shared', status: 'completed' as const, attempt: 1 },
  { stepId: 'task-2', stepName: 'Tarefa 2', parentStepId: 'parallel', agentName: 'Agent B', input: 'shared', status: 'completed' as const, attempt: 1 },
];

describe('sub-agency comment grouping', () => {
  it('groups root comments by step and keeps nested invocations recursive without duplication', () => {
    const outer = {
      agencyId: 'child',
      agencyName: 'Child',
      wrapperStepId: 'wrapper',
      wrapperStepName: 'Delegate',
      wrapperVisitId: 'wrapper-visit',
      wrapperAttempt: 1,
    };
    const inner = {
      agencyId: 'grandchild',
      agencyName: 'Grandchild',
      wrapperStepId: 'nested-wrapper',
      wrapperStepName: 'Nested',
      wrapperVisitId: 'nested-visit',
      wrapperAttempt: 2,
    };
    const result = groupSubagencyComments(
      [
        { ...comment('root', [], undefined, 'step-root'), executionScope: null },
        comment('child-a', [outer]),
        comment('child-b', [outer]),
        comment('nested', [outer, inner]),
      ],
      records,
    );

    expect(result.rootStepGroups).toHaveLength(1);
    expect(result.rootStepGroups[0]?.items.map((item) => item.id)).toEqual(['root']);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].items.map((item) => item.id)).toEqual(['child-a', 'child-b']);
    expect(result.groups[0].children[0].items.map((item) => item.id)).toEqual(['nested']);
  });

  it('orders grouped root comments from oldest to newest', () => {
    const result = groupSubagencyComments(
      [
        { ...comment('older', [], '2026-09-01T21:39:40Z', 'step-older'), executionScope: null },
        { ...comment('newer', [], '2026-09-01T21:39:42Z', 'step-newer'), executionScope: null },
      ],
      records,
    );

    expect(result.rootStepGroups.map((group) => group.items[0]?.id)).toEqual(['older', 'newer']);
  });

  it('interleaves root step groups and sub-agency groups chronologically', () => {
    const outer = {
      agencyId: 'child',
      agencyName: 'Child',
      wrapperStepId: 'wrapper',
      wrapperStepName: 'Delegate',
      wrapperVisitId: 'wrapper-visit',
      wrapperAttempt: 1,
    };
    const grouped = groupSubagencyComments(
      [
        { ...comment('executor', [], '2026-09-02T10:00:00.000Z', 'step-root'), executionScope: null },
        comment('subagency', [outer], '2026-09-02T10:05:00.000Z'),
        { ...comment('parallel', [], '2026-09-02T10:10:00.000Z', 'parallel'), executionScope: null },
      ],
      records,
    );
    const timeline = buildInterleavedCommentTimeline(grouped);

    expect(timeline.map((entry) => (entry.kind === 'step-group' ? entry.group.key : entry.group.key))).toEqual([
      'step-root:1:',
      'wrapper-visit',
      'parallel:1:',
    ]);
  });

  it('uses stable tie-breakers when timestamps match', () => {
    const grouped = groupSubagencyComments(
      [
        { ...comment('later-root', [], '2026-09-02T10:00:00.000Z', 'step-newer'), executionScope: null },
        { ...comment('earlier-root', [], '2026-09-02T10:00:00.000Z', 'step-older'), executionScope: null },
      ],
      records,
    );
    const timeline = buildInterleavedCommentTimeline(grouped);

    expect(timeline.map((entry) => entry.group.key)).toEqual(['step-newer:1:', 'step-older:1:']);
  });

  it('groups parallel child comments and send_task under the parent step', () => {
    const grouped = groupItemsByStep(
      [
        { ...comment('child-a', [], '2026-09-02T10:01:00.000Z', 'task-1'), executionScope: null },
        { ...comment('child-b', [], '2026-09-02T10:02:00.000Z', 'task-2'), executionScope: null },
        {
          id: 'send-parallel',
          kind: 'send_task' as const,
          fromAgentName: 'Paralelo · Tarefa 1 + Tarefa 2',
          toAgentName: 'Finalizado',
          instruction: 'Encerrar',
          stepId: 'parallel',
          attempt: 1,
          createdAt: '2026-09-02T10:03:00.000Z',
          executionScope: null,
        },
      ],
      records,
    );

    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.key.startsWith('parallel:1:')).toBe(true);
    expect(grouped[0]?.items.map((item) => item.id)).toEqual(['child-a', 'child-b', 'send-parallel']);
    expect(commentStepGroupKey({ stepId: 'task-1', attempt: 1, executionScope: null }, records)).toBe('parallel:1:');
  });
});
