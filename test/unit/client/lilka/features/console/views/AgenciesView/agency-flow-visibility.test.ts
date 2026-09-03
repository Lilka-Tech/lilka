import { describe, expect, it } from 'bun:test';
import {
  getFlowVisibleSteps,
  isFlowCollapsedParallelChild,
} from '@/client/lilka/features/console/views/AgenciesView/agency-flow-visibility';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

function step(id: string, overrides: Partial<StepResponse> = {}): StepResponse {
  return { id, name: id, order: 1, agencyId: 'agency-1', agentId: null, allowedNextStepIds: [], ...overrides } as StepResponse;
}

describe('agency-flow-visibility', () => {
  it('collapses parallel children under a pure container parent', () => {
    const steps = [
      step('parallel', { parallelChildren: [step('branch-a', { parentId: 'parallel', agentId: 'agent-a' })] }),
      step('branch-a', { parentId: 'parallel', agentId: 'agent-a' }),
      step('branch-b', { parentId: 'parallel', agentId: 'agent-b' }),
    ];
    const stepsById = new Map(steps.map((item) => [item.id, item]));

    expect(isFlowCollapsedParallelChild('branch-a', stepsById)).toBe(true);
    expect(isFlowCollapsedParallelChild('branch-b', stepsById)).toBe(true);
    expect(getFlowVisibleSteps(steps).map((item) => item.id)).toEqual(['parallel']);
  });

  it('keeps legacy parallel children visible when the parent has an agent', () => {
    const steps = [
      step('parallel', { agentId: 'agent-parent', parallelChildren: [step('branch-a', { parentId: 'parallel', agentId: 'agent-a' })] }),
      step('branch-a', { parentId: 'parallel', agentId: 'agent-a' }),
    ];
    const stepsById = new Map(steps.map((item) => [item.id, item]));

    expect(isFlowCollapsedParallelChild('branch-a', stepsById)).toBe(false);
    expect(getFlowVisibleSteps(steps).map((item) => item.id)).toEqual(['parallel', 'branch-a']);
  });

  it('keeps sub-agency child steps visible when the parent is a sub-agency wrapper', () => {
    const steps = [
      step('sub', { subAgencyId: 'child-agency' }),
      step('inner', { parentId: 'sub', agentId: 'agent-inner' }),
    ];
    const stepsById = new Map(steps.map((item) => [item.id, item]));

    expect(isFlowCollapsedParallelChild('inner', stepsById)).toBe(false);
    expect(getFlowVisibleSteps(steps).map((item) => item.id)).toEqual(['sub', 'inner']);
  });

  it('treats a child with a missing parent as visible', () => {
    const steps = [step('branch-a', { parentId: 'missing-parent', agentId: 'agent-a' })];
    const stepsById = new Map(steps.map((item) => [item.id, item]));

    expect(isFlowCollapsedParallelChild('branch-a', stepsById)).toBe(false);
    expect(getFlowVisibleSteps(steps).map((item) => item.id)).toEqual(['branch-a']);
  });
});
