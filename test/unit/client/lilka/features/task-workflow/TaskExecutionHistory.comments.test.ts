import { describe, expect, it } from 'bun:test';
import { groupSubagencyComments } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory';

const comment = (
  id: string,
  path: Array<{ agencyId: string; agencyName: string; wrapperStepId: string; wrapperStepName: string; wrapperVisitId: string; wrapperAttempt: number }>,
) => ({
  id,
  stepId: `step-${id}`,
  attempt: 1,
  type: 'finding',
  authorType: 'agent',
  body: id,
  createdAt: '2026-09-01T21:39:41Z',
  executionScope: { agencyId: path.at(-1)?.agencyId ?? null, stepVisitId: `visit-${id}`, invocationPath: path },
});

describe('sub-agency comment grouping', () => {
  it('keeps root comments flat and groups nested invocations recursively without duplication', () => {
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
    const result = groupSubagencyComments([
      { ...comment('root', []), executionScope: null },
      comment('child-a', [outer]),
      comment('child-b', [outer]),
      comment('nested', [outer, inner]),
    ]);

    expect(result.root.map((item) => item.id)).toEqual(['root']);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].comments.map((item) => item.id)).toEqual(['child-a', 'child-b']);
    expect(result.groups[0].children[0].comments.map((item) => item.id)).toEqual(['nested']);
  });
});
