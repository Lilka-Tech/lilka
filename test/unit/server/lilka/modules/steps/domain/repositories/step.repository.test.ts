import { describe, expect, it } from 'bun:test';
import { StepRepositoryAdapter } from '@/server/lilka/steps/outbound/adapters/step.repository.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('StepRepositoryAdapter.findSequenceByAgency', () => {
  it('preserves an explicit curation stage on creation', async () => {
    const repository = new StepRepositoryAdapter(
      createPinoLoggerMock() as any,
      {
        create: (value: unknown) => value,
        save: async (value: unknown) => value,
      } as any,
    );
    expect((await repository.create({ agencyId: 'agency', name: 'Custom label', curationStage: 'classify' })).curationStage).toBe('classify');
    expect((await repository.create({ agencyId: 'agency', name: 'Ordinary' })).curationStage).toBeNull();
  });
  it('queries only root steps', async () => {
    let capturedFindArgs: any;

    const repositoryMock = {
      find: async (args: any) => {
        capturedFindArgs = args;
        return [];
      },
    };

    const stepRepository = new StepRepositoryAdapter(createPinoLoggerMock() as any, repositoryMock as any);

    await stepRepository.findSequenceByAgency('agency-1');

    expect(capturedFindArgs.where.agencyId).toBe('agency-1');
    expect(capturedFindArgs.where.parentId).toBeDefined();
  });
});
