import { describe, expect, it } from 'bun:test';
import { AGENT_NODE_H } from '@/client/lilka/components/molecules/AgentNode';
import { autoLayout } from '@/client/lilka/features/console/components/FlowCanvas';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';

function step(input: Partial<StepResponse> & Pick<StepResponse, 'id' | 'name' | 'order'>): StepResponse {
  return {
    description: null,
    agencyId: 'agency-1',
    agentId: 'agent-1',
    subAgencyId: null,
    parentId: null,
    isQualityGate: false,
    returnToStepId: null,
    maxRetries: 3,
    ...input,
  };
}

describe('FlowCanvas autoLayout', () => {
  it('places parallel branches below their parent step', () => {
    const layout = autoLayout([
      step({ id: 'parent', name: 'Parent', order: 1 }),
      step({ id: 'branch-a', name: 'Branch A', order: 1, parentId: 'parent' }),
      step({ id: 'branch-b', name: 'Branch B', order: 2, parentId: 'parent' }),
      step({ id: 'next', name: 'Next', order: 2 }),
    ]);

    expect(layout.positions['branch-a'].x).toBe(layout.positions.parent.x);
    expect(layout.positions['branch-b'].x).toBe(layout.positions.parent.x);
    expect(layout.positions['branch-a'].y).toBeGreaterThan(layout.positions.parent.y + AGENT_NODE_H);
    expect(layout.positions['branch-b'].y).toBeGreaterThan(layout.positions['branch-a'].y);
    expect(layout.parallelGroups[0].bbox.y).toBeGreaterThan(layout.positions.parent.y);
    expect(layout.positions.next.x).toBeGreaterThan(layout.parallelGroups[0].bbox.x + layout.parallelGroups[0].bbox.w);
    expect(layout.edges).toContainEqual({ from: 'parent', to: 'branch-a' });
    expect(layout.edges).toContainEqual({ from: 'branch-a', to: 'next' });
  });
});
