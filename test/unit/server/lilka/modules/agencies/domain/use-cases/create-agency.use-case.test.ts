import { describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agencyId = '00000000-0000-0000-0000-000000000101' as UUID;

describe('CreateAgencyUseCase', () => {
  it('creates agency and creates version', async () => {
    let savedData: any;
    let versionedAgency: any;

    const repo = {
      findAll: async () => [],
      findByProjectId: async () => [],
      create: async (data: any) => {
        savedData = data;
        return { ...data, id: agencyId };
      },
    } as any;

    const agencyVersionContract = {
      createVersion: async (agency: any) => {
        versionedAgency = agency;
      },
    } as any;

    const agencyFinalStepService = {
      ensureTerminalSteps: async (id: UUID) => ({
        finalStep: { id: 'final-step', agencyId: id, name: 'Finalizado', stepKind: 'final' },
        failStep: { id: 'fail-step', agencyId: id, name: 'Falha', stepKind: 'fail' },
      }),
    } as any;

    const useCase = new CreateAgencyUseCase(createPinoLoggerMock() as any, repo, agencyVersionContract, agencyFinalStepService);

    const result = await useCase.execute({
      name: 'Test',
      description: 'desc',
    });

    expect(savedData.name).toBe('Test');
    expect(versionedAgency.id).toBe(agencyId);
    expect(result.id).toBe(agencyId);
  });

  it('rejects a duplicate name in the same project', async () => {
    const projectId = '00000000-0000-0000-0000-000000000201' as UUID;
    const repo = {
      findByProjectId: async () => [{ id: agencyId, name: 'Delivery', projectId }],
    } as any;
    const useCase = new CreateAgencyUseCase(createPinoLoggerMock() as any, repo, {} as any, {} as any);

    await expect(useCase.execute({ name: ' delivery ', description: 'desc', projectId })).rejects.toThrow(/already exists/i);
  });

  it('auto-links agencies created inside a project workspace', async () => {
    const projectId = '00000000-0000-0000-0000-000000000201' as UUID;
    let linked: { projectId: UUID; agencyId: UUID } | null = null;

    const repo = {
      findAll: async () => [],
      findByProjectId: async () => [],
      create: async (data: any) => ({ ...data, id: agencyId }),
    } as any;

    const useCase = new CreateAgencyUseCase(
      createPinoLoggerMock() as any,
      repo,
      { createVersion: async () => undefined } as any,
      { ensureTerminalSteps: async () => ({ finalStep: { id: 'final' }, failStep: { id: 'fail' } }) } as any,
      {
        linkAgencyToProject: async (nextProjectId: UUID, nextAgencyId: UUID) => {
          linked = { projectId: nextProjectId, agencyId: nextAgencyId };
        },
      } as any,
    );

    await useCase.execute({ name: 'Delivery', description: 'desc', projectId });

    expect(linked).toEqual({ projectId, agencyId });
  });
});
