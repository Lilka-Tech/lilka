import { describe, expect, it } from 'bun:test';
import type { StepDto } from '@/server/modules/lilka/steps/inbound/dtos/step.dtos';

describe('workflow-step-data helpers', () => {
  it('maps raw steps into normalized step data', async () => {
    const { toStepData } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.js'
    );

    const raw: StepDto = {
      id: 'step-1',
      name: 'Entrypoint',
      description: 'Start here',
      order: 2,
      numberOfReexecutions: 3,
      agentId: 'agent-1',
      subAgencyId: 'agency-2',
      parentId: 'parent-1',
    };

    expect(toStepData(raw)).toEqual({
      id: 'step-1',
      name: 'Entrypoint',
      description: 'Start here',
      order: 2,
      agentId: 'agent-1',
      subAgencyId: 'agency-2',
      parentId: 'parent-1',
      numberOfReexecutions: 3,
    });
  });

  it('builds workflow columns grouping top-level and parallel children', async () => {
    const { buildWorkflowColumns } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.js'
    );

    const steps = [
      { id: 'a', name: 'A', order: 1 },
      { id: 'c1', name: 'A1', order: 1, parentId: 'a' },
      { id: 'b', name: 'B', order: 0 },
      { id: 'c2', name: 'A2', order: 1, parentId: 'a' },
    ];

    expect(buildWorkflowColumns(steps)).toEqual([
      {
        parentStep: { id: 'b', name: 'B', order: 0 },
        parallelSteps: [],
      },
      {
        parentStep: { id: 'a', name: 'A', order: 1 },
        parallelSteps: [
          { id: 'c1', name: 'A1', order: 1, parentId: 'a' },
          { id: 'c2', name: 'A2', order: 1, parentId: 'a' },
        ],
      },
    ]);
  });

  it('builds reorder updates only for changed top-level orders', async () => {
    const { buildReorderUpdates } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.js'
    );

    const steps = [
      { id: 'a', name: 'A', order: 0 },
      { id: 'b', name: 'B', order: 1 },
      { id: 'c', name: 'C', order: 2 },
    ];

    expect(buildReorderUpdates(steps, 'c', 0)).toEqual([
      { id: 'c', order: 0 },
      { id: 'a', order: 1 },
      { id: 'b', order: 2 },
    ]);

    expect(buildReorderUpdates(steps, 'b', 1)).toEqual([]);
  });
});
