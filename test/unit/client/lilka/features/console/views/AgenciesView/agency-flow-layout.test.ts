import { describe, expect, it } from 'bun:test';
import { buildAgencyFlowLayout } from '@/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

function step(id: string, name: string, order: number, overrides: Partial<StepResponse> = {}): StepResponse {
  return { id, name, order, agencyId: 'agency-1', agentId: null, allowedNextStepIds: [], ...overrides } as StepResponse;
}

function nodeConnectorY(node: { y: number; height: number }): number {
  return node.y + node.height / 2;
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

  it('aligns the full main flow chain to the center of branching terminals', () => {
    const branchSteps = [
      step('executor', 'Executor', 1, { allowedNextStepIds: ['sub'] }),
      step('sub', 'Novo passo', 2, { allowedNextStepIds: ['parallel'], subAgencyId: 'sub-agency' } as Partial<StepResponse>),
      step('parallel', 'Paralelo', 3, { allowedNextStepIds: ['review'] }),
      step('review', 'Avaliador', 4, { allowedNextStepIds: ['final', 'fail'] }),
      step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
      step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
    ];
    const layout = buildAgencyFlowLayout(branchSteps, null, 'monitor');
    const executor = layout.nodes.find((node) => node.step.id === 'executor')!;
    const sub = layout.nodes.find((node) => node.step.id === 'sub')!;
    const parallel = layout.nodes.find((node) => node.step.id === 'parallel')!;
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    const finalNode = layout.nodes.find((node) => node.step.id === 'final')!;
    const failNode = layout.nodes.find((node) => node.step.id === 'fail')!;
    const branchCenter = (nodeConnectorY(finalNode) + nodeConnectorY(failNode)) / 2;
    for (const node of [executor, sub, parallel, review]) {
      expect(nodeConnectorY(node)).toBeCloseTo(branchCenter, 0);
    }
  });

  it('does not render collapsed parallel branch children as separate monitor nodes', () => {
    const parallelSteps = [
      step('executor', 'Executor', 1, { allowedNextStepIds: ['parallel'] }),
      step('parallel', 'Paralelo', 2, {
        allowedNextStepIds: ['review'],
        parallelChildren: [
          step('branch-a', 'Branch A', 1, { parentId: 'parallel', agentId: 'agent-a' }),
          step('branch-b', 'Branch B', 2, { parentId: 'parallel', agentId: 'agent-b' }),
        ],
      }),
      step('branch-a', 'Branch A', 1, { parentId: 'parallel', agentId: 'agent-a' }),
      step('branch-b', 'Branch B', 2, { parentId: 'parallel', agentId: 'agent-b' }),
      step('review', 'Avaliador', 3, { allowedNextStepIds: ['final', 'fail'] }),
      step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
      step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
    ];
    const layout = buildAgencyFlowLayout(parallelSteps, null, 'monitor');

    expect(layout.nodes.map((node) => node.step.id)).toEqual(['executor', 'parallel', 'review', 'final', 'fail']);
    expect(layout.nodes.some((node) => node.step.id === 'branch-a' || node.step.id === 'branch-b')).toBe(false);
  });

  it('centers a parent node between multiple branch targets', () => {
    const branchSteps = [
      step('draft', 'Draft', 1, { allowedNextStepIds: ['review'] }),
      step('review', 'Avaliador', 2, { allowedNextStepIds: ['final', 'fail'] }),
      step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
      step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
    ];
    const layout = buildAgencyFlowLayout(branchSteps, null, 'monitor');
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    const finalNode = layout.nodes.find((node) => node.step.id === 'final')!;
    const failNode = layout.nodes.find((node) => node.step.id === 'fail')!;
    const reviewConnectorY = nodeConnectorY(review);
    const finalConnectorY = nodeConnectorY(finalNode);
    const failConnectorY = nodeConnectorY(failNode);
    const branchCenter = (finalConnectorY + failConnectorY) / 2;
    expect(Math.abs(reviewConnectorY - branchCenter)).toBeLessThanOrEqual(1);
  });

  it('keeps monitor step cards at a fixed height regardless of task count', () => {
    const columns: RunColumnData[] = [
      {
        stepId: 'review',
        stepName: 'Review',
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

    const emptyReview = empty.nodes.find((node) => node.step.id === 'review')!;
    const populatedReview = populated.nodes.find((node) => node.step.id === 'review')!;
    expect(populatedReview.height).toBe(emptyReview.height);
    expect(populated.edges.map((edge) => [edge.source.step.id, edge.target.step.id])).toEqual([
      ['draft', 'review'],
      ['review', 'final'],
    ]);
  });
});
