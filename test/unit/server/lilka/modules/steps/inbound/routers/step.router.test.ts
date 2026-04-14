import { describe, expect, it } from 'bun:test';
import { StepFormatter } from '@/server/lilka/steps/inbound/formatters/step.formatter';
import { StepRouter } from '@/server/lilka/steps/inbound/routers/step.router';

describe('StepRouter', () => {
  it('delegates querySteps to service', async () => {
    const result = {
      data: [
        {
          id: '1',
          name: 'step',
          order: 0,
          agencyId: 'a',
          isQualityGate: false,
          maxRetries: 3,
        },
      ],
      total: 1,
    } as any;

    const formatter = new StepFormatter();
    const router = new StepRouter(
      {
        querySteps: async () => result,
      } as any,
      formatter,
    );

    const output = await router.querySteps();
    expect(output).toEqual(formatter.toPagedOutput(result));
  });
});
