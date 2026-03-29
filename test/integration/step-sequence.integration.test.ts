import { describe, expect, it } from 'bun:test';
import { StepExecutionService } from '@/server/modules/steps/domain/services/step-execution.service';
import { collectGeneratorResult } from '../utils/collect-generator-result';

describe('Step execution sequence integration', () => {
  it('executes parallel children once and then persists parent once', async () => {
    const executionRecords: Array<{ stepId: string; output?: string }> = [];

    const child1 = {
      id: 'child-1',
      agent: { id: 'agent-1' },
      parallelChildren: [],
      agency: { id: 'agency-1' },
    } as any;

    const child2 = {
      id: 'child-2',
      agent: { id: 'agent-2' },
      parallelChildren: [],
      agency: { id: 'agency-1' },
    } as any;

    const parent = {
      id: 'parent-1',
      parallelChildren: [child1, child2],
      agency: { id: 'agency-1' },
    } as any;

    const service = new StepExecutionService(
      {
        findSequenceByAgency: async () => [parent],
      } as any,
      {
        generateStream: async function* (_agent: any, options: { userPrompt: string }) {
          yield { type: 'text-delta', textDelta: '' } as any;
          return `${options.userPrompt}-done`;
        },
      } as any,
      {
        publishStepStart: () => {},
        publishStepDone: () => {},
        persistStepExecution: async (step: { id: string }, _input: string, output?: string) => {
          executionRecords.push({ stepId: step.id, output });
          return {} as any;
        },
      } as any,
    );

    await collectGeneratorResult(service.executeStepSequence('agency-1', 'seed-input'));

    const executedStepIds = executionRecords.map((record) => record.stepId);

    expect(executedStepIds.filter((id) => id === 'child-1')).toHaveLength(1);
    expect(executedStepIds.filter((id) => id === 'child-2')).toHaveLength(1);
    expect(executedStepIds.filter((id) => id === 'parent-1')).toHaveLength(1);
  });
});
