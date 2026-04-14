import { describe, expect, it } from 'bun:test';
import { AgencyPackageMapper } from '@/server/lilka/packages/outbound/mappers/agency-package.mapper';

const mapper = new AgencyPackageMapper();

describe('AgencyPackageMapper', () => {
  it('maps AgencyEntity to PackageAgency', () => {
    const entity = {
      id: 'agency-1',
      name: 'My Workflow',
      description: 'A test workflow',
      outputPath: '/Users/test/output',
      outputFormat: 'md',
      enableDirectChat: true,
      triggerFolder: '/Users/test/watch',
      parentAgencyId: null,
      steps: [
        {
          id: 'step-1',
          name: 'Step 1',
          description: 'First step',
          order: 0,
          isQualityGate: false,
          maxRetries: 3,
          numberOfReexecutions: null,
          agentId: 'agent-1',
          agent: { id: 'agent-1', name: 'Turbo' },
          subAgencyId: null,
          subAgency: null,
          returnToStep: null,
          parent: null,
          parallelChildren: [],
        },
      ],
    } as any;

    const result = mapper.toPackageAgency(entity);

    expect(result.name).toBe('My Workflow');
    expect(result.outputFormat).toBe('md');
    expect(result.enableDirectChat).toBe(true);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].agentRef).toBe('Turbo');
    expect(result.steps[0].subAgency).toBeNull();
    expect(result).not.toHaveProperty('id');
    expect(result).not.toHaveProperty('outputPath');
    expect(result).not.toHaveProperty('triggerFolder');
  });

  it('maps step with returnToStep reference', () => {
    const step = {
      id: 'step-2',
      name: 'Retry Step',
      description: null,
      order: 1,
      isQualityGate: true,
      maxRetries: 3,
      numberOfReexecutions: null,
      agent: { id: 'agent-1', name: 'Turbo' },
      subAgency: null,
      returnToStep: { id: 'step-1', name: 'Step 1' },
      parent: null,
      parallelChildren: [],
    } as any;

    const result = mapper.toPackageStep(step);
    expect(result.returnToStepRef).toBe('Step 1');
    expect(result.isQualityGate).toBe(true);
  });

  it('maps step with parallel children', () => {
    const step = {
      id: 'step-p',
      name: 'Parent',
      description: null,
      order: 0,
      isQualityGate: false,
      maxRetries: 3,
      numberOfReexecutions: null,
      agent: null,
      subAgency: null,
      returnToStep: null,
      parent: null,
      parallelChildren: [
        {
          id: 'step-c1',
          name: 'Child 1',
          description: null,
          order: 0,
          isQualityGate: false,
          maxRetries: 3,
          numberOfReexecutions: null,
          agent: { id: 'a1', name: 'Agent A' },
          subAgency: null,
          returnToStep: null,
          parent: { id: 'step-p', name: 'Parent' },
          parallelChildren: [],
        },
      ],
    } as any;

    const result = mapper.toPackageStep(step);
    expect(result.parallelChildren).toHaveLength(1);
    expect(result.parallelChildren[0].name).toBe('Child 1');
    expect(result.parallelChildren[0].agentRef).toBe('Agent A');
    expect(result.parallelChildren[0].parentRef).toBe('Parent');
  });
});
