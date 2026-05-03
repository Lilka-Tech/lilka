import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

import type { AgencyLookupContract } from '@/server/lilka/projects/domain/contracts/agency-lookup.contract';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { WorkspaceToolSchemas } from '@/server/lilka/tools/outbound/registry/tools/lilka-workspace-tools/workspace.config';
import { getMetadataArgsStorage } from 'typeorm';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 *
 * **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7**
 *
 * This test encodes the EXPECTED (correct) behavior. It will FAIL on unfixed code,
 * confirming the bugs exist. After the fix is applied, this test should PASS.
 *
 * Bug conditions tested:
 * 1. WorkspaceToolSchemas SHOULD contain schemas for project tools (currently missing)
 * 3. ProjectEntity SHOULD have a linkedAgentId column (currently missing)
 */

// ─── Helpers ────────────────────────────────────────────────────────────────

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
        linkedAgentIds: data.linkedAgentIds ?? [],
        linkedAgencyIds: data.linkedAgencyIds ?? [],
        createdAt: now,
        updatedAt: now,
      } as ProjectEntity;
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

function createInMemoryAgencyLookupContract(
  agencies: Array<{ id: string }>,
): AgencyLookupContract {
  const store = new Map<string, { id: string }>();
  for (const agency of agencies) {
    store.set(agency.id, agency);
  }

  return {
    findAgencyById: async (id: string) => store.get(id) ?? null,
  } as AgencyLookupContract;
}

/**
 * Helper to get TypeORM column names for an entity class using getMetadataArgsStorage.
 */
function getEntityColumnNames(entityClass: Function): string[] {
  const storage = getMetadataArgsStorage();
  return storage.columns
    .filter((col) => col.target === entityClass)
    .map((col) => col.propertyName);
}

const projectNameArb = fc
  .string({ minLength: 1, maxLength: 100 })
  .filter((s) => s.length >= 1 && s.length <= 100);

// ─── Project Tool Names ─────────────────────────────────────────────────────

const PROJECT_TOOL_NAMES = [
  'list_projects',
  'create_project',
  'update_project',
  'delete_project',
  'link_agency_to_project',
  'unlink_agency_from_project',
  'link_agent_to_project',
  'unlink_agent_from_project',
] as const;

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Bug Condition Exploration: Project Creation Fix', () => {
  describe('Bug 1: WorkspaceToolSchemas SHOULD contain project tool schemas', () => {
    it('for any project tool name, WorkspaceToolSchemas should have a registered schema', () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...PROJECT_TOOL_NAMES),
          (toolName) => {
            const schema = WorkspaceToolSchemas[toolName];
            expect(schema).toBeDefined();
            expect(schema.name).toBe(toolName);
          },
        ),
        { numRuns: 50 },
      );
    });
  });

  describe('Bug 2: LinkAgencyToProjectUseCase SHOULD allow linking agencies', () => {
    it('linking an agency should succeed (not throw)', () => {
      fc.assert(
        fc.asyncProperty(projectNameArb, async (name) => {
          const repo = createInMemoryProjectRepository();

          // Create a project
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const [project, createErr] = await createUseCase.execute({ name });
          expect(createErr).toBeNull();

          const agencyId = crypto.randomUUID();
          const agencyLookup = createInMemoryAgencyLookupContract([
            { id: agencyId },
          ]);

          const linkUseCase = new LinkAgencyToProjectUseCase(makeLogger(), repo, agencyLookup);
          const updated = await linkUseCase.execute({
            projectId: project!.id,
            agencyId,
          });

          expect(updated.linkedAgencyIds).toContain(agencyId);
        }),
        { numRuns: 50 },
      );
    });
  });

  describe('Bug 3: ProjectEntity SHOULD have a linkedAgentId column', () => {
    it('ProjectEntity should define linkedAgentId as a TypeORM column', () => {
      fc.assert(
        fc.property(fc.constant(null), () => {
          const columnNames = getEntityColumnNames(ProjectEntity);
          expect(columnNames).toContain('linkedAgentId');
        }),
        { numRuns: 5 },
      );
    });
  });
});
