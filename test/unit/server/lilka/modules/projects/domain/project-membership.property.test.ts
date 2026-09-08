import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { AgencyLookupContract } from '@/server/lilka/projects/domain/contracts/agency-lookup.contract';
import type { AgentLookupContract } from '@/server/lilka/projects/domain/contracts/agent-lookup.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agent-from-project.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

function createInMemoryProjectRepository() {
  const store = new Map<string, ProjectEntity>();

  return {
    create: async (data: Partial<ProjectEntity>): Promise<ProjectEntity> => {
      const id = crypto.randomUUID();
      const now = new Date();
      const entity = {
        id,
        name: data.name!,
        emoji: data.emoji ?? null,
        description: data.description ?? null,
        linkedAgencyId: data.linkedAgencyId ?? null,
        linkedAgentIds: data.linkedAgentIds ?? [],
        linkedAgencyIds: data.linkedAgencyIds ?? [],
        remoteVersion: data.remoteVersion ?? 0,
        createdAt: now,
        updatedAt: now,
      } as ProjectEntity;
      store.set(id, entity);
      return entity;
    },
    findById: async (id: string): Promise<ProjectEntity | null> => store.get(id) ?? null,
    findAll: async (): Promise<ProjectEntity[]> => Array.from(store.values()),
    update: async (id: string, data: Partial<ProjectEntity>): Promise<void> => {
      const existing = store.get(id);
      if (existing) {
        store.set(id, { ...existing, ...data, updatedAt: new Date() });
      }
    },
    delete: async (id: string): Promise<void> => {
      store.delete(id);
    },
  } as any;
}

const agentLookup: AgentLookupContract = {
  findAgentById: async (id) => ({ id }),
};

const agencyLookup: AgencyLookupContract = {
  findAgencyById: async (id) => ({ id }),
};

const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((value) => value.trim().length > 0);

describe('Project memberships', () => {
  it('links multiple agents without duplicating the same agent', () => {
    return fc.assert(
      fc.asyncProperty(projectNameArb, fc.uuid(), fc.uuid(), async (name, firstAgentId, secondAgentId) => {
        fc.pre(firstAgentId !== secondAgentId);
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const linkUseCase = new LinkAgentToProjectUseCase(makeLogger(), repo, agentLookup);
        const [project, err] = await createUseCase.execute({ name });
        expect(err).toBeNull();

        await linkUseCase.execute({ projectId: project!.id, agentId: firstAgentId });
        await linkUseCase.execute({ projectId: project!.id, agentId: secondAgentId });
        const updated = await linkUseCase.execute({ projectId: project!.id, agentId: firstAgentId });

        expect(updated.linkedAgentIds).toEqual([firstAgentId, secondAgentId]);
      }),
      { numRuns: 40 },
    );
  });

  it('unlinks one agent without removing the others', () => {
    return fc.assert(
      fc.asyncProperty(projectNameArb, fc.uuid(), fc.uuid(), async (name, firstAgentId, secondAgentId) => {
        fc.pre(firstAgentId !== secondAgentId);
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const unlinkUseCase = new UnlinkAgentFromProjectUseCase(makeLogger(), repo);
        const [project, err] = await createUseCase.execute({ name });
        expect(err).toBeNull();
        await repo.update(project!.id, { linkedAgentIds: [firstAgentId, secondAgentId] });

        const updated = await unlinkUseCase.execute({ projectId: project!.id, agentId: firstAgentId });

        expect(updated.linkedAgentIds).toEqual([secondAgentId]);
      }),
      { numRuns: 40 },
    );
  });

  it('links multiple agencies without duplicating the same agency', () => {
    return fc.assert(
      fc.asyncProperty(projectNameArb, fc.uuid(), fc.uuid(), async (name, firstAgencyId, secondAgencyId) => {
        fc.pre(firstAgencyId !== secondAgencyId);
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const linkUseCase = new LinkAgencyToProjectUseCase(makeLogger(), repo, agencyLookup);
        const [project, err] = await createUseCase.execute({ name });
        expect(err).toBeNull();

        await linkUseCase.execute({ projectId: project!.id, agencyId: firstAgencyId });
        await linkUseCase.execute({ projectId: project!.id, agencyId: secondAgencyId });
        const updated = await linkUseCase.execute({ projectId: project!.id, agencyId: firstAgencyId });

        expect(updated.linkedAgencyIds).toEqual([firstAgencyId, secondAgencyId]);
      }),
      { numRuns: 40 },
    );
  });
});
