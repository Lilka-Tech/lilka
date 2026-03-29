import { describe, expect, it } from 'bun:test';
import { StepExecutionService } from '@/server/modules/steps/domain/services/step-execution.service';
import { collectGeneratorResult } from '../../../../../../utils/collect-generator-result';

describe('StepExecutionService', () => {
  it('persists leaf step execution only once', async () => {
    const executionPayloads: Array<{
      type: string;
      stepId: string;
      input?: string;
      output?: string;
    }> = [];

    const step = {
      id: 'step-1',
      description: 'Do it',
      agent: { id: 'agent-1' },
      agency: { id: 'agency-1' },
      parallelChildren: [],
    } as any;

    const service = new StepExecutionService(
      {
        findSequenceByAgency: async () => [step],
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: 'chunk' } as any;
          return 'leaf-output';
        },
      } as any,
      {
        publishStepStart: () => {},
        publishStepDone: () => {},
        persistStepExecution: async (stepArg: any, input: string, output: string) => {
          executionPayloads.push({
            type: 'step',
            stepId: stepArg.id,
            input,
            output,
          });
        },
      } as any,
    );

    const { result } = await collectGeneratorResult(
      service.executeStepSequence('agency-1', 'original-input'),
    );

    expect(result).toBe('leaf-output');
    expect(executionPayloads).toHaveLength(1);
    expect(executionPayloads[0].stepId).toBe('step-1');
  });
});
