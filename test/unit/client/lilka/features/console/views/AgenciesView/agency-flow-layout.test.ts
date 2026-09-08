import { describe, expect, it } from 'bun:test';
import {
  buildAgencyFlowEdgePath,
  buildAgencyFlowLayout,
  classifyAgencyFlowEdge,
  parseAgencyFlowEdgePathEndpoints,
} from '@/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

function step(id: string, name: string, order: number, overrides: Partial<StepResponse> = {}): StepResponse {
  return { id, name, order, agencyId: 'agency-1', agentId: null, allowedNextStepIds: [], ...overrides } as StepResponse;
}

function nodeConnectorY(node: { y: number; height: number }): number {
  return node.y + node.height / 2;
}

function connectorX(node: { x: number; width: number }): number {
  return node.x + node.width;
}

function lilkaVideoAgencySteps(overrides: { reviewNext?: string[] } = {}) {
  return [
    step('understand', 'Understand', 1, { allowedNextStepIds: ['editorial'] }),
    step('editorial', 'Editorial Parallel', 2, { allowedNextStepIds: ['build'] }),
    step('build', 'Build Video', 3, { allowedNextStepIds: ['review'] }),
    step('review', 'Review', 4, {
      allowedNextStepIds: overrides.reviewNext ?? ['final', 'fail'],
    }),
    step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
    step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
  ];
}

function layoutVideoAgency(overrides: { reviewNext?: string[] } = {}) {
  return buildAgencyFlowLayout(lilkaVideoAgencySteps(overrides), null, 'monitor', [], 'understand');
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

  it('routes skip-layer fan-in through a shared vertical trunk before the target', () => {
    const branchSteps = [
      step('understand', 'Understand', 1, { allowedNextStepIds: ['editorial', 'review'] }),
      step('editorial', 'Editorial Parallel', 2, { allowedNextStepIds: ['build', 'review'] }),
      step('build', 'Build Video', 3, { allowedNextStepIds: ['review'] }),
      step('review', 'Review', 4, { allowedNextStepIds: ['final', 'fail'] }),
      step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
      step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
    ];
    const layout = buildAgencyFlowLayout(branchSteps, null, 'monitor', [], 'understand');
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    const skipEdges = layout.edges.filter((edge) => edge.target.step.id === 'review' && edge.source.layer < edge.target.layer - 1);
    expect(skipEdges.length).toBeGreaterThanOrEqual(2);
    const approachX = review.x - 28;
    for (const edge of skipEdges) {
      const path = buildAgencyFlowEdgePath(edge, layout.nodes);
      expect(classifyAgencyFlowEdge(edge)).toBe('skip');
      expect(path).toContain(`L ${approachX}`);
    }
  });

  it('routes terminal fan-out through vertical trunks instead of diagonal beziers', () => {
    const branchSteps = [
      step('review', 'Review', 1, { allowedNextStepIds: ['final', 'fail'] }),
      step('final', 'Finalizado', 999_998, { stepKind: 'final' }),
      step('fail', 'Falha', 999_999, { stepKind: 'fail' }),
    ];
    const layout = buildAgencyFlowLayout(branchSteps, null, 'monitor');
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    const finalEdge = layout.edges.find((edge) => edge.target.step.id === 'final')!;
    const failEdge = layout.edges.find((edge) => edge.target.step.id === 'fail')!;
    const finalPath = buildAgencyFlowEdgePath(finalEdge!, layout.nodes);
    const failPath = buildAgencyFlowEdgePath(failEdge!, layout.nodes);
    expect(finalPath.startsWith(`M ${review.x + review.width} `)).toBe(true);
    expect(failPath.startsWith(`M ${review.x + review.width} `)).toBe(true);
    expect(classifyAgencyFlowEdge(finalEdge!)).toBe('branch');
    expect(classifyAgencyFlowEdge(failEdge!)).toBe('branch');
    expect(finalPath).not.toBe(failPath);
  });

  it('keeps the linear agency chain forward-only without phantom skip edges', () => {
    const layout = layoutVideoAgency();
    const forwardPairs = layout.edges.map((edge) => [edge.source.step.id, edge.target.step.id]);
    expect(forwardPairs).toEqual([
      ['understand', 'editorial'],
      ['editorial', 'build'],
      ['build', 'review'],
      ['review', 'final'],
      ['review', 'fail'],
    ]);
    for (const edge of layout.edges) {
      expect(classifyAgencyFlowEdge(edge)).not.toBe('skip');
      expect(classifyAgencyFlowEdge(edge)).not.toBe('back');
      const endpoints = parseAgencyFlowEdgePathEndpoints(buildAgencyFlowEdgePath(edge, layout.nodes));
      expect(endpoints.x1).toBe(connectorX(edge.source));
      expect(endpoints.y1).toBeCloseTo(nodeConnectorY(edge.source), 0);
      expect(endpoints.x2).toBe(edge.target.x);
      expect(endpoints.y2).toBeCloseTo(nodeConnectorY(edge.target), 0);
    }
    const mainChain = ['understand', 'editorial', 'build', 'review'] as const;
    const chainYs = mainChain.map((id) => nodeConnectorY(layout.nodes.find((node) => node.step.id === id)!));
    expect(Math.max(...chainYs) - Math.min(...chainYs)).toBeLessThanOrEqual(1);
  });

  it('anchors the agency entry step as the leftmost executable card', () => {
    const layout = layoutVideoAgency({
      reviewNext: ['final', 'fail', 'understand', 'editorial', 'build'],
    });
    const understand = layout.nodes.find((node) => node.step.id === 'understand')!;
    const editorial = layout.nodes.find((node) => node.step.id === 'editorial')!;
    const build = layout.nodes.find((node) => node.step.id === 'build')!;
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    const executable = layout.nodes.filter((node) => node.step.stepKind !== 'final' && node.step.stepKind !== 'fail');
    expect(understand.x).toBe(Math.min(...executable.map((node) => node.x)));
    expect(understand.layer).toBe(0);
    expect(editorial.layer).toBe(1);
    expect(build.layer).toBe(2);
    expect(review.layer).toBe(3);
    expect(understand.x).toBeLessThan(editorial.x);
    expect(editorial.x).toBeLessThan(build.x);
    expect(build.x).toBeLessThan(review.x);
  });

  it('routes feedback edges underneath and preserves correct source-to-target direction', () => {
    const layout = layoutVideoAgency({
      reviewNext: ['final', 'fail', 'understand', 'editorial', 'build'],
    });
    const bottom = Math.max(...layout.nodes.map((node) => node.y + node.height));
    const backEdges = layout.edges.filter((edge) => classifyAgencyFlowEdge(edge) === 'back');
    expect(backEdges.map((edge) => [edge.source.step.id, edge.target.step.id]).sort()).toEqual(
      [
        ['review', 'build'],
        ['review', 'editorial'],
        ['review', 'understand'],
      ].sort(),
    );
    for (const edge of backEdges) {
      const path = buildAgencyFlowEdgePath(edge, layout.nodes);
      const endpoints = parseAgencyFlowEdgePathEndpoints(path);
      expect(endpoints.x1).toBe(connectorX(edge.source));
      expect(endpoints.x2).toBe(edge.target.x);
      expect(endpoints.y2).toBeCloseTo(nodeConnectorY(edge.target), 0);
      const laneYs = [...path.matchAll(/L [\d.]+ ([\d.]+)/g)].map((match) => Number(match[1]));
      expect(laneYs.some((laneY) => laneY > bottom)).toBe(true);
    }
    const understand = layout.nodes.find((node) => node.step.id === 'understand')!;
    const editorial = layout.nodes.find((node) => node.step.id === 'editorial')!;
    const build = layout.nodes.find((node) => node.step.id === 'build')!;
    const review = layout.nodes.find((node) => node.step.id === 'review')!;
    for (const node of [understand, editorial, build, review]) {
      expect(nodeConnectorY(node)).toBeCloseTo(nodeConnectorY(review), 0);
    }
    expect(layout.height).toBeGreaterThan(bottom + 48);
  });

  it('does not let feedback edges pull earlier cards out of alignment', () => {
    const withoutFeedback = layoutVideoAgency();
    const withFeedback = layoutVideoAgency({ reviewNext: ['final', 'fail', 'understand'] });
    for (const id of ['understand', 'editorial', 'build', 'review'] as const) {
      const base = withoutFeedback.nodes.find((node) => node.step.id === id)!;
      const cycled = withFeedback.nodes.find((node) => node.step.id === id)!;
      expect(cycled.y).toBe(base.y);
      expect(cycled.x).toBe(base.x);
    }
  });
});

it('preserves explicit entry and graph direction with shuffled IDs and a disconnected incoming step', () => {
  const steps = [
    step('a-orphan', 'Orphan', 0, { allowedNextStepIds: ['z-entry'] }),
    step('b-end', 'End', 1, { allowedNextStepIds: ['final'] }),
    step('z-entry', 'Entry', 2, { allowedNextStepIds: ['m-middle'] }),
    step('m-middle', 'Middle', 3, { allowedNextStepIds: ['b-end'] }),
    step('final', 'Final', 4, { stepKind: 'final' }),
  ];
  for (const input of [steps, [...steps].reverse()]) {
    const layout = buildAgencyFlowLayout(input, null, 'monitor', [], 'z-entry');
    const layers = new Map(layout.nodes.map((node) => [node.step.id, node.layer]));
    expect(layers.get('z-entry')).toBe(0);
    expect(layers.get('m-middle')).toBe(1);
    expect(layers.get('b-end')).toBe(2);
    expect(classifyAgencyFlowEdge(layout.edges.find((edge) => edge.source.step.id === 'a-orphan')!)).toBe('back');
  }
});
