import { describe, expect, it } from 'bun:test';
import { StepService } from '@/server/modules/steps/domain/services/step.service';

describe('StepService', () => {
  it('queries steps with options', async () => {
    let capturedOptions: any;

    const service = new StepService(
      {
        findAll: async (opts: any) => {
          capturedOptions = opts;
          return { data: [], total: 0 };
        },
      } as any,
      {} as any,
    );

    await service.querySteps({ limit: 10, offset: 0 });
    expect(capturedOptions).toEqual({ limit: 10, offset: 0 });
  });

  it('delegates executeStepSequence to StepExecutionService', async () => {
    const service = new StepService(
      { findAll: async () => ({ data: [], total: 0 }) } as any,
      {
        executeStepSequence: async function* () {
          yield { type: 'text-delta', textDelta: 'test' } as any;
          return 'done';
        },
      } as any,
    );

    const chunks: any[] = [];
    for await (const chunk of service.executeStepSequence('agency-1', 'input')) {
      chunks.push(chunk);
    }
    expect(chunks).toHaveLength(1);
    expect(chunks[0].textDelta).toBe('test');
  });
});
