import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateBoardTaskUseCase } from '@/server/lilka/board-tasks/domain/use-cases/create-board-task.use-case';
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
  'create_board_task',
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
    private readonly createBoardTaskUseCase: CreateBoardTaskUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_projects',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve a list of all projects in the workspace. ' +
          'Returns IDs, names, icons (emojis), and summaries of linked agencies and agents. ' +
          'Use this to navigate the workspace organizational structure.',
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
          'Create a new project container. Projects serve as organizational hubs to group related agents and agencies, ' +
          'making them easier to manage in the UI and providing a shared logical context. ' +
          'After creation, use the link tools to populate the project with resources.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Descriptive name for the project (e.g., "CustomerSupport", "AlphaRelease").' },
            emoji: { type: 'string', description: 'Optional visual icon (emoji) for the project.' },
            description: { type: 'string', description: 'Detailed summary of the projects goal.' },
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
        description:
          'Update the metadata of an existing project. ' +
          'Allows renaming, changing the visual icon, or updating the project description. ' +
          'Requires the project ID from list_projects.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the project to update.' },
            name: { type: 'string', description: 'Updated display name.' },
            emoji: { type: 'string', description: 'Updated emoji icon.' },
            description: { type: 'string', description: 'Updated description.' },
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
        description:
          'Permanently delete a project container. ' +
          'Deleting a project removes the organizational links, but DOES NOT delete the actual agents or agencies previously linked to it. ' +
          'This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the project to delete.' } },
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
          'Associate an agency with a project. ' +
          'This creates a visual and logical connection, grouping the agency under the projects dashboard. ' +
          'Does not affect the agencies internal logic.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'The unique ID of the target project.' },
            agencyId: { type: 'string', description: 'The unique ID of the agency to link.' },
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
        description: 'Remove the association between an agency and a project. The agency remains intact but is no longer grouped here.',
        parametersSchema: {
          type: 'object',
          properties: { projectId: { type: 'string', description: 'The unique ID of the project.' } },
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
        description: 'Associate an agent with a project. ' + 'Creates a logical grouping for the agent within the project workspace.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'The unique ID of the project.' },
            agentId: { type: 'string', description: 'The unique ID of the agent to link.' },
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
        description: 'Remove the association between an agent and a project.',
        parametersSchema: {
          type: 'object',
          properties: { projectId: { type: 'string', description: 'The unique ID of the project.' } },
          required: ['projectId'],
        },
        execute: async ({ projectId, agentId }: { projectId: string; agentId?: string }) => {
          const project = await this.unlinkAgentFromProjectUseCase.execute({ projectId, agentId: agentId ?? '' });
          return WorkspaceToolResultHelper.build('project', 'agent_unlinked', { id: project.id, name: project.name });
        },
      },
      {
        name: 'create_board_task',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Create a task on a project board. Board tasks track work items that can be dispatched to agencies for execution.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'The unique ID of the project.' },
            title: { type: 'string', description: 'Title of the board task.' },
            description: { type: 'string', description: 'Optional description of the task.' },
            suggestedAgencyId: { type: 'string', description: 'UUID of an agency that could handle this task.' },
          },
          required: ['projectId', 'title'],
        },
        execute: async ({
          projectId,
          title,
          description,
          suggestedAgencyId,
        }: {
          projectId: string;
          title: string;
          description?: string;
          suggestedAgencyId?: string;
        }) => {
          const task = await this.createBoardTaskUseCase.execute({ projectId, title, description, suggestedAgencyId });
          return WorkspaceToolResultHelper.build('board_task', 'created', { id: task.id, name: task.title });
        },
      },
    ]);
  }
}
