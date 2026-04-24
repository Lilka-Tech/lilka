import { describe, expect, it } from 'bun:test';
import { StepBoundaryService } from '@/server/lilka/steps/domain/services/step-boundary.service';

describe('StepBoundaryService', () => {
  it('filters legacy entrypoint and output rows that have no executable target', () => {
    const steps = [
      { id: 'entry', name: 'Entrypoint' },
      { id: 'spec', name: 'Spec', agentId: 'agent-1' },
      { id: 'out', name: 'Output' },
      { id: 'review', name: 'Review', subAgencyId: 'agency-2' },
    ];

    expect(StepBoundaryService.filterBoundarySteps(steps).map((step) => step.id)).toEqual(['spec', 'review']);
  });

  it('keeps steps named entrypoint or output when they are explicitly wired to an agent', () => {
    const steps = [
      { id: 'entry', name: 'Entrypoint', agentId: 'agent-1' },
      { id: 'out', name: 'Output', agentId: 'agent-2' },
    ];

    expect(StepBoundaryService.filterBoundarySteps(steps).map((step) => step.id)).toEqual(['entry', 'out']);
  });
});
