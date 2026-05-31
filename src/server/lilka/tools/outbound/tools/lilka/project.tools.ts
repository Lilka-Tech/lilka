import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { UnlinkAgencyFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const PROJECT_WORKSPACE_TOOL_NAMES = [
  'list_projects',
  'create_project',
  'update_project',
  'delete_project',
  'link_agency_to_project',
  'unlink_agency_from_project',
  'link_agent_to_project',
  'unlink_agent_from_project',
] as const;

@Injectable()
export class ProjectTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryProjectsUseCase: QueryProjectsUseCase,
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly updateProjectUseCase: UpdateProjectUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly linkAgencyToProjectUseCase: LinkAgencyToProjectUseCase,
    private readonly unlinkAgencyFromProjectUseCase: UnlinkAgencyFromProjectUseCase,
    private readonly linkAgentToProjectUseCase: LinkAgentToProjectUseCase,
    private readonly unlinkAgentFromProjectUseCase: UnlinkAgentFromProjectUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_projects',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all projects in the workspace. Returns id, name, emoji, description, linkedAgencyId and linkedAgentId of each project. ' +
          'Use this to discover existing projects before creating or modifying.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const projects = await this.queryProjectsUseCase.execute();
          return projects.map((project) => this.workspaceMappers.mapProjectSummary(project));
        },
      },
      {
        name: 'create_project',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a new project. Projects are containers that group agencies and agents for visual organization. ' +
          'After creating, you can link agencies and agents to the project.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Project name (e.g. "Marketing", "Product Launch")' },
            emoji: { type: 'string', description: 'Emoji icon for the project (e.g. "🚀", "📊"). Optional.' },
            description: { type: 'string', description: 'Description of the project purpose' },
          },
          required: ['name'],
        },
        execute: async ({ name, emoji, description }: { name: string; emoji?: string; description?: string }) => {
          const [project, err] = await this.createProjectUseCase.execute({ name, emoji, description });
          if (err || !project) throw err || new Error('Failed to create project');
          return WorkspaceToolResultHelper.build('project', 'created', {
            id: project.id,
            name: project.name,
            navigateTo: { panel: 'PROJECT_DETAIL', projectId: project.id },
          });
        },
      },
      {
        name: 'update_project',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update an existing project. Lets you change name, emoji and description. Use list_projects to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the project to update' },
            name: { type: 'string', description: 'New name' },
            emoji: { type: 'string', description: 'New emoji icon' },
            description: { type: 'string', description: 'New description' },
          },
          required: ['id'],
        },
        execute: async ({ id, name, emoji, description }: { id: string; name?: string; emoji?: string; description?: string }) => {
          const project = await this.updateProjectUseCase.execute({ id, name, emoji, description });
          return WorkspaceToolResultHelper.build('project', 'updated', {
            id: project.id,
            name: project.name,
            navigateTo: { panel: 'PROJECT_DETAIL', projectId: id },
          });
        },
      },
      {
        name: 'delete_project',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a project. This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the project to delete' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          await this.deleteProjectUseCase.execute(id);
          return WorkspaceToolResultHelper.build('project', 'deleted', { id });
        },
      },
      {
        name: 'link_agency_to_project',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Link an agency to a project. This creates a visual association between the agency and the project. ' +
          'Use list_projects and list_agencies to find the IDs.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'ID of the project' },
            agencyId: { type: 'string', description: 'ID of the agency to link' },
          },
          required: ['projectId', 'agencyId'],
        },
        execute: async ({ projectId, agencyId }: { projectId: string; agencyId: string }) => {
          const project = await this.linkAgencyToProjectUseCase.execute({ projectId, agencyId });
          return WorkspaceToolResultHelper.build('project', 'agency_linked', {
            id: project.id,
            name: project.name,
            extra: { agencyId },
          });
        },
      },
      {
        name: 'unlink_agency_from_project',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Unlink an agency from a project. Removes the visual association.',
        parametersSchema: {
          type: 'object',
          properties: { projectId: { type: 'string', description: 'ID of the project to unlink the agency from' } },
          required: ['projectId'],
        },
        execute: async ({ projectId, agencyId }: { projectId: string; agencyId?: string }) => {
          const project = await this.unlinkAgencyFromProjectUseCase.execute({ projectId, agencyId: agencyId ?? '' });
          return WorkspaceToolResultHelper.build('project', 'agency_unlinked', { id: project.id, name: project.name });
        },
      },
      {
        name: 'link_agent_to_project',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Link an agent to a project. This creates a visual association between the agent and the project. ' +
          'Use list_projects and list_agents to find the IDs.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'ID of the project' },
            agentId: { type: 'string', description: 'ID of the agent to link' },
          },
          required: ['projectId', 'agentId'],
        },
        execute: async ({ projectId, agentId }: { projectId: string; agentId: string }) => {
          const project = await this.linkAgentToProjectUseCase.execute({ projectId, agentId });
          return WorkspaceToolResultHelper.build('project', 'agent_linked', {
            id: project.id,
            name: project.name,
            extra: { agentId },
          });
        },
      },
      {
        name: 'unlink_agent_from_project',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Unlink an agent from a project. Removes the visual association.',
        parametersSchema: {
          type: 'object',
          properties: { projectId: { type: 'string', description: 'ID of the project to unlink the agent from' } },
          required: ['projectId'],
        },
        execute: async ({ projectId, agentId }: { projectId: string; agentId?: string }) => {
          const project = await this.unlinkAgentFromProjectUseCase.execute({ projectId, agentId: agentId ?? '' });
          return WorkspaceToolResultHelper.build('project', 'agent_unlinked', { id: project.id, name: project.name });
        },
      },
    ]);
  }
}
