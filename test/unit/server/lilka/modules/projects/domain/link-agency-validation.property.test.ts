import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

import type { AgencyLookupContract } from '@/server/lilka/projects/domain/contracts/agency-lookup.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 8: Vinculação de agência a projeto
 *
 * **Validates: Requirements 2.4, 2.5**
 *
 * For any agency that exists and any project that exists, linking should succeed
 * and the agency should be added to linkedAgencyIds.
 *
 * with tasks and do not do direct chat. Linking is purely a visual association.
 */

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map.
 */
function createInMemoryProjectRepository() {
  const store = new Map<string, ProjectEntity>();

  return {
    create: async (data: Partial<ProjectEntity>): Promise<ProjectEntity> => {
      const id = crypto.randomUUID();
      const now = new Date();
      const entity: ProjectEntity = {
        id,
        name: data.name!,
        emoji: data.emoji ?? null,
        description: data.description ?? null,
        linkedAgencyId: data.linkedAgencyId ?? null,
        linkedAgencyIds: data.linkedAgencyIds ?? [],
        linkedAgentIds: data.linkedAgentIds ?? [],
        visibility: data.visibility ?? ProjectVisibility.PRIVATE,
        ownerId: data.ownerId ?? null,
        inviteCode: data.inviteCode ?? null,
        remoteVersion: data.remoteVersion ?? 0,
        createdAt: now,
        updatedAt: now,
      };
      store.set(id, entity);
      return entity;
    },
    findById: async (id: string): Promise<ProjectEntity | null> => {
      return store.get(id) ?? null;
    },
    findAll: async (): Promise<ProjectEntity[]> => {
      return Array.from(store.values());
    },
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

/**
 * Creates an in-memory AgencyLookupContract mock that returns agencies from a Map.
 */
function createInMemoryAgencyLookupContract(agencies: Array<{ id: string }>): AgencyLookupContract {
  const store = new Map<string, { id: string }>();
  for (const agency of agencies) {
    store.set(agency.id, agency);
  }

  return {
    findAgencyById: async (id: string) => store.get(id) ?? null,
  } as AgencyLookupContract;
}

/**
 * Arbitrary: valid project name (1-100 printable characters).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.length >= 1 && s.length <= 100);

describe('Feature: chat-projects-agency-view, Property 8: Vinculacao de agencia', () => {
  it('links any existing agency to a project', () => {
    fc.assert(
      fc.asyncProperty(projectNameArb, async (name) => {
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const [project, createErr] = await createUseCase.execute({ name });
        expect(createErr).toBeNull();

        const agencyId = crypto.randomUUID();
        const agencyLookup = createInMemoryAgencyLookupContract([{ id: agencyId }]);
        const linkUseCase = new LinkAgencyToProjectUseCase(makeLogger(), repo, agencyLookup);
        const updated = await linkUseCase.execute({ projectId: project!.id, agencyId });

        expect(updated.linkedAgencyId).toBe(agencyId);
        expect(updated.linkedAgencyIds).toContain(agencyId);
      }),
      { numRuns: 100 },
    );
  });
});
