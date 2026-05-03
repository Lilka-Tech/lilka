import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { UnlinkAgencyFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class ProjectWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly queryProjectsUseCase: QueryProjectsUseCase,
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly updateProjectUseCase: UpdateProjectUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly linkAgencyToProjectUseCase: LinkAgencyToProjectUseCase,
    private readonly unlinkAgencyFromProjectUseCase: UnlinkAgencyFromProjectUseCase,
    private readonly linkAgentToProjectUseCase: LinkAgentToProjectUseCase,
    private readonly unlinkAgentFromProjectUseCase: UnlinkAgentFromProjectUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_projects', async () => {
      const projects = await this.queryProjectsUseCase.execute();
      return projects.map((project) => this.workspaceMappers.mapProjectSummary(project));
    });

    this.register('create_project', async ({ name, emoji, description }: { name: string; emoji?: string; description?: string }) => {
      const [project, err] = await this.createProjectUseCase.execute({
        name,
        emoji,
        description,
      });
      if (err || !project) throw err || new Error('Failed to create project');
      return WorkspaceToolResultHelper.build('project', 'created', {
        id: project.id,
        name: project.name,
        navigateTo: { panel: 'PROJECT_DETAIL', projectId: project.id },
      });
    });

    this.register('update_project', async ({ id, name, emoji, description }: { id: string; name?: string; emoji?: string; description?: string }) => {
      const project = await this.updateProjectUseCase.execute({ id, name, emoji, description });
      return WorkspaceToolResultHelper.build('project', 'updated', {
        id: project.id,
        name: project.name,
        navigateTo: { panel: 'PROJECT_DETAIL', projectId: id },
      });
    });

    this.register('delete_project', async ({ id }: { id: string }) => {
      await this.deleteProjectUseCase.execute(id);
      return WorkspaceToolResultHelper.build('project', 'deleted', { id });
    });

    this.register('link_agency_to_project', async ({ projectId, agencyId }: { projectId: string; agencyId: string }) => {
      const project = await this.linkAgencyToProjectUseCase.execute({ projectId, agencyId });
      return WorkspaceToolResultHelper.build('project', 'agency_linked', {
        id: project.id,
        name: project.name,
        extra: { agencyId },
      });
    });

    this.register('unlink_agency_from_project', async ({ projectId, agencyId }: { projectId: string; agencyId?: string }) => {
      const effectiveAgencyId = agencyId ?? '';
      const project = await this.unlinkAgencyFromProjectUseCase.execute({ projectId, agencyId: effectiveAgencyId });
      return WorkspaceToolResultHelper.build('project', 'agency_unlinked', {
        id: project.id,
        name: project.name,
      });
    });

    this.register('link_agent_to_project', async ({ projectId, agentId }: { projectId: string; agentId: string }) => {
      const project = await this.linkAgentToProjectUseCase.execute({ projectId, agentId });
      return WorkspaceToolResultHelper.build('project', 'agent_linked', {
        id: project.id,
        name: project.name,
        extra: { agentId },
      });
    });

    this.register('unlink_agent_from_project', async ({ projectId, agentId }: { projectId: string; agentId?: string }) => {
      const effectiveAgentId = agentId ?? '';
      const project = await this.unlinkAgentFromProjectUseCase.execute({ projectId, agentId: effectiveAgentId });
      return WorkspaceToolResultHelper.build('project', 'agent_unlinked', {
        id: project.id,
        name: project.name,
      });
    });
  }
}
