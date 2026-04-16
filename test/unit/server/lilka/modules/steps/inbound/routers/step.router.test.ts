import { describe, expect, it } from 'bun:test';
import { StepFormatter } from '@/server/lilka/steps/inbound/formatters/step.formatter';
import { StepRouter } from '@/server/lilka/steps/inbound/routers/step.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('StepRouter', () => {
  it('delegates querySteps to use-case', async () => {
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
      createPinoLoggerMock() as any,
      { execute: async () => result } as any, // queryStepsUseCase
      { execute: async () => null } as any, // queryStepByIdUseCase
      { execute: async () => [] } as any, // queryStepsByAgencyUseCase
      { execute: async () => ({}) } as any, // createStepUseCase
      { execute: async () => null } as any, // updateStepUseCase
      { execute: async () => ({}) } as any, // deleteStepUseCase
      formatter,
    );

    const output = await router.querySteps();
    expect(output).toEqual(formatter.toStepPagedListResponse(result));
  });
});
