import { describe, expect, it } from 'bun:test';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UpdateAgencyUseCase', () => {
  it('updates agency and creates version', async () => {
    let updatedId: string | undefined;
    let updatedData: any;
    let versionedAgency: any;

    const repo = {
      update: async (id: string, data: any) => {
        updatedId = id;
        updatedData = data;
        return { id, ...data };
      },
    } as any;

    const agencyVersionContract = {
      updateVersion: async (agency: any) => {
        versionedAgency = agency;
      },
    } as any;

    const useCase = new UpdateAgencyUseCase(createPinoLoggerMock() as any, repo, agencyVersionContract);

    const result = await useCase.execute('a1' as any, { name: 'Updated' });

    expect(updatedId).toBe('a1');
    expect(updatedData).toEqual({ name: 'Updated' });
    expect(versionedAgency.id).toBe('a1');
    expect(result.id).toBe('a1');
  });
});
