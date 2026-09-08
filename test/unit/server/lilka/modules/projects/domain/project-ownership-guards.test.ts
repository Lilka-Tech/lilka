import { describe, expect, it } from 'bun:test';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const projectId = '11111111-1111-4111-8111-111111111111';
const foreignProjectId = '22222222-2222-4222-8222-222222222222';
const resourceId = '33333333-3333-4333-8333-333333333333';

function projectRepository() {
  let project = { id: projectId, name: 'Project A', linkedAgentIds: [], linkedAgencyIds: [], linkedAgencyId: null };
  return {
    findById: async () => project,
    findAll: async () => [project],
    update: async (_id: string, patch: Record<string, unknown>) => {
      project = { ...project, ...patch } as typeof project;
    },
  } as any;
}

describe('project ownership guards', () => {
  it('rejects direct links to an agent owned by another project without mutating membership', async () => {
    const repository = projectRepository();
    const useCase = new LinkAgentToProjectUseCase(createPinoLoggerMock() as any, repository, {
      findAgentById: async () => ({ id: resourceId, scopeProjectId: foreignProjectId }),
    });

    await expect(useCase.execute({ projectId, agentId: resourceId })).rejects.toThrow('must be copied instead of linked');
    expect((await repository.findById()).linkedAgentIds).toEqual([]);
  });

  it('rejects direct links to an agency owned by another project without mutating membership', async () => {
    const repository = projectRepository();
    const useCase = new LinkAgencyToProjectUseCase(createPinoLoggerMock() as any, repository, {
      findAgencyById: async () => ({ id: resourceId, projectId: foreignProjectId }),
    });

    await expect(useCase.execute({ projectId, agencyId: resourceId })).rejects.toThrow('must be copied instead of linked');
    expect((await repository.findById()).linkedAgencyIds).toEqual([]);
  });

  it('keeps same-project and global resources linkable idempotently', async () => {
    const agentRepository = projectRepository();
    const agentUseCase = new LinkAgentToProjectUseCase(
      createPinoLoggerMock() as any,
      agentRepository,
      {
        findAgentById: async () => ({ id: resourceId, scopeProjectId: projectId }),
      },
      {
        updateAgent: async () => ({}),
      } as any,
    );
    await agentUseCase.execute({ projectId, agentId: resourceId });
    await agentUseCase.execute({ projectId, agentId: resourceId });
    expect((await agentRepository.findById()).linkedAgentIds).toEqual([resourceId]);

    const agencyRepository = projectRepository();
    const agencyUseCase = new LinkAgencyToProjectUseCase(createPinoLoggerMock() as any, agencyRepository, {
      findAgencyById: async () => ({ id: resourceId, projectId: null }),
    });
    await agencyUseCase.execute({ projectId, agencyId: resourceId });
    await agencyUseCase.execute({ projectId, agencyId: resourceId });
    expect((await agencyRepository.findById()).linkedAgencyIds).toEqual([resourceId]);
  });
});
