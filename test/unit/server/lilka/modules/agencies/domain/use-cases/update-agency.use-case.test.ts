import { describe, expect, it } from 'bun:test';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agencyId = '00000000-0000-0000-0000-000000000103' as UUID;

describe('UpdateAgencyUseCase', () => {
  it('updates agency and creates version', async () => {
    let updatedId: UUID | undefined;
    let updatedData: any;
    let versionedAgency: any;

    const repo = {
      findById: async () => ({ id: agencyId, name: 'Old', projectId: null }),
      findAll: async () => [{ id: agencyId, name: 'Old', projectId: null }],
      update: async (id: UUID, data: any) => {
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

    const result = await useCase.execute(agencyId, { name: 'Updated' });

    expect(updatedId).toBe(agencyId);
    expect(updatedData).toEqual({ name: 'Updated' });
    expect(versionedAgency.id).toBe(agencyId);
    expect(result.id).toBe(agencyId);
  });

  it('rejects renaming to an existing name in the same project', async () => {
    const projectId = '00000000-0000-0000-0000-000000000203' as UUID;
    const repo = {
      findById: async () => ({ id: agencyId, name: 'Old', projectId }),
      findByProjectId: async () => [
        { id: agencyId, name: 'Old', projectId },
        { id: 'other', name: 'Delivery', projectId },
      ],
    } as any;
    const useCase = new UpdateAgencyUseCase(createPinoLoggerMock() as any, repo, {} as any);

    await expect(useCase.execute(agencyId, { name: 'DELIVERY' })).rejects.toThrow(/already exists/i);
  });
});
