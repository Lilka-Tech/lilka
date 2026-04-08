import { describe, expect, it } from 'bun:test';
import { StepRepository } from '@/server/modules/lilka/steps/domain/repositories/step.repository';

describe('StepRepository.findSequenceByAgency', () => {
  it('queries only root steps', async () => {
    let capturedFindArgs: any;

    const repositoryMock = {
      find: async (args: any) => {
        capturedFindArgs = args;
        return [];
      },
    };

    const stepRepository = new StepRepository(repositoryMock as any);

    await stepRepository.findSequenceByAgency('agency-1');

    expect(capturedFindArgs.where.agency.id).toBe('agency-1');
    expect(capturedFindArgs.where.parent).toBeDefined();
    expect(capturedFindArgs.where.parent._type).toBe('isNull');
  });
});
