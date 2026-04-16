import { describe, expect, it } from 'bun:test';
import { QueryStepsUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('QueryStepsUseCase', () => {
  it('queries steps with options', async () => {
    let capturedOptions: any;

    const useCase = new QueryStepsUseCase(makeLogger(), {
      findAll: async (opts: any) => {
        capturedOptions = opts;
        return { data: [], total: 0 };
      },
    } as any);

    await useCase.execute({ limit: 10, offset: 0 });
    expect(capturedOptions).toEqual({ limit: 10, offset: 0 });
  });
});
