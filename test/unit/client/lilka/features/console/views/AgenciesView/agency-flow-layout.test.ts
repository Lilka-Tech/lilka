import { describe, expect, it } from 'bun:test';
import { buildAgencyFlowLayout } from '@/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

function step(id: string, name: string, order: number, overrides: Partial<StepResponse> = {}): StepResponse {
  return { id, name, order, agencyId: 'agency-1', agentId: null, allowedNextStepIds: [], ...overrides } as StepResponse;
}

describe('agency operational flow layout', () => {
  const steps = [
    step('draft', 'Draft', 1, { allowedNextStepIds: ['review'] }),
    step('review', 'Review', 2, { allowedNextStepIds: ['final'] }),
    step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
    step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
  ];

  it('keeps both system terminals visible in the final layer', () => {
    const layout = buildAgencyFlowLayout(steps, null, 'monitor');
    const final = layout.nodes.find((node) => node.step.id === 'final');
    const fail = layout.nodes.find((node) => node.step.id === 'fail');
    const executableLayer = Math.max(
      ...layout.nodes.filter((node) => node.step.stepKind !== 'final' && node.step.stepKind !== 'fail').map((node) => node.layer),
    );

    expect(final?.layer).toBe(executableLayer + 1);
    expect(fail?.layer).toBe(executableLayer + 1);
    expect(final?.expanded).toBe(false);
    expect(fail?.expanded).toBe(false);
  });

  it('reserves vertical space for multiple task cards without changing graph edges', () => {
    const columns: RunColumnData[] = [
      {
        stepId: 'review',
        stepName: 'Review',
        order: 2,
        agentName: null,
        agentId: null,
        agentDescription: null,
        executions: [
          {
            key: 'a',
            taskId: 'a',
            stepId: 'review',
            stepName: 'Review',
            taskLabel: 'A',
            shortId: 'a',
            startedLabel: '',
            status: 'running',
            input: null,
            output: null,
            agentName: null,
            agentId: null,
            agencyVersionLabel: null,
            agentVersionLabel: null,
            validationStatus: 'pending',
          },
          {
            key: 'b',
            taskId: 'b',
            stepId: 'review',
            stepName: 'Review',
            taskLabel: 'B',
            shortId: 'b',
            startedLabel: '',
            status: 'queued',
            input: null,
            output: null,
            agentName: null,
            agentId: null,
            agencyVersionLabel: null,
            agentVersionLabel: null,
            validationStatus: 'pending',
          },
        ],
      },
    ];
    const empty = buildAgencyFlowLayout(steps, null, 'monitor');
    const populated = buildAgencyFlowLayout(steps, null, 'monitor', columns);

    expect(populated.nodes.find((node) => node.step.id === 'review')!.height).toBeGreaterThan(empty.nodes.find((node) => node.step.id === 'review')!.height);
    expect(populated.edges.map((edge) => [edge.source.step.id, edge.target.step.id])).toEqual([
      ['draft', 'review'],
      ['review', 'final'],
    ]);
  });
});
