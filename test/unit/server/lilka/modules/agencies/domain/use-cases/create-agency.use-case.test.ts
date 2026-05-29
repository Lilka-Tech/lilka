import { describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('CreateAgencyUseCase', () => {
  it('creates agency and creates version', async () => {
    let savedData: any;
    let versionedAgency: any;

    const repo = {
      create: async (data: any) => {
        savedData = data;
        return { ...data, id: 'new-id' };
      },
    } as any;

    const agencyVersionContract = {
      createVersion: async (agency: any) => {
        versionedAgency = agency;
      },
    } as any;

    const useCase = new CreateAgencyUseCase(createPinoLoggerMock() as any, repo, agencyVersionContract);

    const result = await useCase.execute({
      name: 'Test',
      description: 'desc',
    });

    expect(savedData.name).toBe('Test');
    expect(versionedAgency.id).toBe('new-id');
    expect(result.id).toBe('new-id');
  });
});
