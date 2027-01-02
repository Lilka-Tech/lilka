import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

if (typeof globalThis.HTMLElement === 'undefined') {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
  });
}

import {
  mapStepExecutionStatus,
  mapTaskStatus,
  type StepExecutionRecord,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { notificationMeta, notificationMetadataChips } from '@/client/lilka/features/inbox/utils';

const { buildLineExecutionModel } = await import('@/client/lilka/features/task-workflow/utils/lineExecutionModel');

describe('Human Gate client execution model & notifications', () => {
  it('maps waiting_human statuses and exposes active visit in LineExecutionModel', () => {
    expect(mapTaskStatus('waiting_human')).toBe('waiting_human');
    expect(mapStepExecutionStatus('waiting_human')).toBe('waiting_human');

    const records: StepExecutionRecord[] = [
      {
        visitId: 'v-1',
        stepId: 's-exec',
        stepName: 'Executor',
        agentName: 'Engineer',
        input: 'Implement feature',
        output: 'Done',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-25T10:00:00.000Z',
        completedAt: '2026-12-25T10:01:00.000Z',
      },
      {
        visitId: 'v-2',
        stepId: 's-gate',
        stepName: 'Human Review',
        agentName: null,
        input: 'Please review diff',
        status: 'waiting_human',
        attempt: 1,
        startedAt: '2026-12-25T10:01:01.000Z',
      },
    ];
    const task: TaskLike = {
      id: 't-1',
      status: 'waiting_human',
      input: 'Implement feature',
      stepId: 's-gate',
      completedStepIds: ['s-exec'],
      createdAt: '2026-12-25T10:00:00.000Z',
    };

    const model = buildLineExecutionModel({
      task,
      records,
      messages: [],
      stationDefinitions: [
        { id: 's-exec', name: 'Executor', agentName: 'Engineer', stepKind: 'normal', allowedNextStepIds: ['s-gate'] },
        { id: 's-gate', name: 'Human Review', stepKind: 'human_gate', allowedNextStepIds: ['s-final'] },
      ],
      entryStepId: 's-exec',
    });

    expect(model.activeVisitKey).toBe('visit:v-2');
    expect(model.activeStationName).toBe('Human Review');
    expect(model.progress.find((item) => item.id === 's-gate')?.status).toBe('waiting_human');
  });

  it('formats human_gate_pending inbox notifications with station chip', () => {
    const meta = notificationMeta('human_gate_pending');
    expect(meta.icon).toBe('User');

    const chips = notificationMetadataChips('human_gate_pending', {
      agencyName: 'Delivery Line',
      stepName: 'Human Review',
      taskId: 'abcdef12-0000-0000-0000-000000000000',
    });
    expect(chips.map((c) => `${c.key}:${c.value}`)).toEqual(['agencyName:Delivery Line', 'stepName:Human Review', 'taskId:t_abcdef']);
  });
});
