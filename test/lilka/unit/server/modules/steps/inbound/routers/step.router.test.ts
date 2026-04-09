import { describe, expect, it } from 'bun:test';
import { StepRouter } from '@/server/modules/lilka/steps/inbound/routers/step.router';

describe('StepRouter', () => {
  it('delegates querySteps to service', async () => {
    const result = { data: [{ id: '1' }], total: 1 } as any;

    const router = new StepRouter({
      querySteps: async () => result,
    } as any);

    const output = await router.querySteps();
    expect(output).toEqual(result);
  });
});
