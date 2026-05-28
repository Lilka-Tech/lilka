import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { getMetadataArgsStorage } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { UnlinkAgencyFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agency-from-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { WorkspaceToolSchemas } from '@/server/lilka/tools/outbound/registry/tools/lilka-workspace-tools/workspace.config';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 2: Preservation — Operações Existentes Inalteradas
 *
 * **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6**
 *
 * These tests capture the CURRENT baseline behavior of the unfixed code.
 * They MUST PASS on the unfixed code, confirming the behavior we need to preserve.
 * After the fix is applied, these tests should STILL PASS (no regressions).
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

// ─── Arbitraries ────────────────────────────────────────────────────────────

const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length >= 1);

const emojiArb = fc.option(fc.string({ minLength: 1, maxLength: 10 }), { nil: undefined });

const descriptionArb = fc.option(fc.string({ minLength: 1, maxLength: 500 }), { nil: undefined });

// ─── Existing Workspace Tool Names ──────────────────────────────────────────

const AGENCY_TOOLS = ['list_agencies', 'create_agency', 'update_agency', 'delete_agency'] as const;
const AGENT_TOOLS = ['list_agents', 'create_agent', 'update_agent', 'delete_agent'] as const;
const SKILL_TOOLS = ['list_skills', 'create_skill', 'update_skill', 'delete_skill'] as const;
const MCP_TOOLS = ['list_mcps', 'create_mcp', 'update_mcp', 'delete_mcp'] as const;
const TRIGGER_TOOLS = ['list_triggers', 'create_trigger', 'update_trigger', 'delete_trigger'] as const;
const STEP_TOOLS = ['list_steps', 'create_step', 'update_step', 'delete_step'] as const;

const ALL_EXISTING_WORKSPACE_TOOLS = [...AGENCY_TOOLS, ...AGENT_TOOLS, ...SKILL_TOOLS, ...MCP_TOOLS, ...TRIGGER_TOOLS, ...STEP_TOOLS] as const;

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Preservation: Existing Operations Unchanged', () => {
  describe('Preservation 1: CRUD de projetos via use cases funciona normalmente', () => {
    it('createProject: for any valid name/emoji/description, creates a project with correct fields', () => {
      fc.assert(
        fc.asyncProperty(projectNameArb, emojiArb, descriptionArb, async (name, emoji, description) => {
          const repo = createInMemoryProjectRepository();
          const useCase = new CreateProjectUseCase(makeLogger(), repo);

          const [project, err] = await useCase.execute({ name, emoji, description });

          expect(err).toBeNull();
          expect(project).not.toBeNull();
          expect(project!.name).toBe(name);
          expect(project!.emoji).toBe(emoji ?? null);
          expect(project!.description).toBe(description ?? null);
          expect(project!.id).toBeDefined();
          expect(typeof project!.id).toBe('string');
        }),
        { numRuns: 50 },
      );
    });

    it('updateProject: for any existing project, update preserves unmodified fields', () => {
      fc.assert(
        fc.asyncProperty(projectNameArb, projectNameArb, async (originalName, newName) => {
          const repo = createInMemoryProjectRepository();
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const updateUseCase = new UpdateProjectUseCase(makeLogger(), repo);

          const [project, createErr] = await createUseCase.execute({
            name: originalName,
            emoji: '🚀',
            description: 'original desc',
          });
          expect(createErr).toBeNull();

          const updated = await updateUseCase.execute({
            id: project!.id,
            name: newName,
          });

          expect(updated.name).toBe(newName);
          // Unmodified fields preserved
          expect(updated.emoji).toBe('🚀');
          expect(updated.description).toBe('original desc');
          expect(updated.id).toBe(project!.id);
        }),
        { numRuns: 50 },
      );
    });

    it('queryProjects: returns all created projects', () => {
      fc.assert(
        fc.asyncProperty(fc.array(projectNameArb, { minLength: 1, maxLength: 5 }), async (names) => {
          const repo = createInMemoryProjectRepository();
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const queryUseCase = new QueryProjectsUseCase(makeLogger(), repo);

          for (const name of names) {
            await createUseCase.execute({ name });
          }

          const projects = await queryUseCase.execute();
          expect(projects.length).toBe(names.length);
        }),
        { numRuns: 30 },
      );
    });
  });

  describe('Preservation 2: Workspace tools existentes estão registradas em WorkspaceToolSchemas', () => {
    it('for any existing workspace tool, the schema is registered with correct name and group', () => {
      fc.assert(
        fc.property(fc.constantFrom(...ALL_EXISTING_WORKSPACE_TOOLS), (toolName) => {
          const schema = WorkspaceToolSchemas[toolName];
          expect(schema).toBeDefined();
          expect(schema.name).toBe(toolName);
          expect(schema.group).toBe(WORKSPACE_TOOL_GROUP);
          expect(schema.description).toBeDefined();
          expect(typeof schema.description).toBe('string');
          expect(schema.description.length).toBeGreaterThan(0);
          expect(schema.parametersSchema).toBeDefined();
          expect(schema.parametersSchema.type).toBe('object');
        }),
        { numRuns: 100 },
      );
    });

    it('agency CRUD tools are all registered', () => {
      fc.assert(
        fc.property(fc.constantFrom(...AGENCY_TOOLS), (toolName) => {
          expect(WorkspaceToolSchemas[toolName]).toBeDefined();
          expect(WorkspaceToolSchemas[toolName].name).toBe(toolName);
        }),
        { numRuns: 20 },
      );
    });

    it('agent CRUD tools are all registered', () => {
      fc.assert(
        fc.property(fc.constantFrom(...AGENT_TOOLS), (toolName) => {
          expect(WorkspaceToolSchemas[toolName]).toBeDefined();
          expect(WorkspaceToolSchemas[toolName].name).toBe(toolName);
        }),
        { numRuns: 20 },
      );
    });
  });

  describe('Preservation 3: UnlinkAgencyFromProject removes agency from linkedAgencyIds', () => {
    it('for any project with a linked agency, unlinkAgency removes that agency from the list', () => {
      fc.assert(
        fc.asyncProperty(projectNameArb, async (name) => {
          const repo = createInMemoryProjectRepository();
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const unlinkUseCase = new UnlinkAgencyFromProjectUseCase(makeLogger(), repo);

          // Create a project
          const [project, createErr] = await createUseCase.execute({ name });
          expect(createErr).toBeNull();

          // Manually link an agency by updating the store
          const agencyId = crypto.randomUUID();
          await repo.update(project!.id, { linkedAgencyIds: [agencyId] });

          // Unlink the agency
          const updated = await unlinkUseCase.execute({
            projectId: project!.id,
            agencyId,
          });

          // After unlinking, the agency should be removed from linkedAgencyIds
          const agencyIds = updated.linkedAgencyIds ?? [];
          expect(agencyIds).not.toContain(agencyId);
        }),
        { numRuns: 50 },
      );
    });

    it('unlinkAgency on a project with multiple agencies only removes the specified one', () => {
      fc.assert(
        fc.asyncProperty(projectNameArb, async (name) => {
          const repo = createInMemoryProjectRepository();
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const unlinkUseCase = new UnlinkAgencyFromProjectUseCase(makeLogger(), repo);

          const [project, createErr] = await createUseCase.execute({ name });
          expect(createErr).toBeNull();

          const agencyId1 = crypto.randomUUID();
          const agencyId2 = crypto.randomUUID();
          await repo.update(project!.id, { linkedAgencyIds: [agencyId1, agencyId2] });

          // Unlink only the first agency
          const updated = await unlinkUseCase.execute({
            projectId: project!.id,
            agencyId: agencyId1,
          });

          const agencyIds = updated.linkedAgencyIds ?? [];
          expect(agencyIds).not.toContain(agencyId1);
          expect(agencyIds).toContain(agencyId2);
        }),
        { numRuns: 50 },
      );
    });
  });

  describe('Preservation 4: ProjectEntity column structure is preserved', () => {
    it('ProjectEntity has expected TypeORM columns', () => {
      fc.assert(
        fc.property(fc.constant(null), () => {
          const storage = getMetadataArgsStorage();
          const columnNames = storage.columns.filter((col) => col.target === ProjectEntity).map((col) => col.propertyName);

          // Core columns that must always exist
          expect(columnNames).toContain('name');
          expect(columnNames).toContain('emoji');
          expect(columnNames).toContain('description');
          expect(columnNames).toContain('linkedAgencyIds');
          expect(columnNames).toContain('linkedAgentIds');
        }),
        { numRuns: 5 },
      );
    });
  });
});
