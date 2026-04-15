import { describe, expect, it } from 'bun:test';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('StepRepository.findSequenceByAgency', () => {
  it('queries only root steps', async () => {
    let capturedFindArgs: any;

    const repositoryMock = {
      find: async (args: any) => {
        capturedFindArgs = args;
        return [];
      },
    };

    const stepRepository = new StepRepository(createPinoLoggerMock() as any, repositoryMock as any);

    await stepRepository.findSequenceByAgency('agency-1');

    expect(capturedFindArgs.where.agency.id).toBe('agency-1');
    expect(capturedFindArgs.where.parent).toBeDefined();
    expect(capturedFindArgs.where.parent._type).toBe('isNull');
  });
});
