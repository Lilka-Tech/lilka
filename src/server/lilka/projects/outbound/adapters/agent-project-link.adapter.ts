import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectLinkContract } from '@/server/lilka/agents/domain/contracts/project-link.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class AgentProjectLinkAdapter extends ProjectLinkContract {
  constructor(
    @InjectPinoLogger(AgentProjectLinkAdapter.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    super();
  }

  async linkAgentToProject(projectId: UUID, agentId: UUID): Promise<void> {
    this.logger.info(`Auto-linking agent ${agentId} to project ${projectId}`);
    const project = await this.projectRepository.findById(projectId);
    if (!project) return;
    const linkedAgentIds = Array.from(new Set([...(project.linkedAgentIds ?? []), agentId]));
    await this.projectRepository.update(projectId, { linkedAgentIds });
  }

  async unlinkAgentFromAllProjects(agentId: UUID): Promise<void> {
    this.logger.info(`Unlinking agent ${agentId} from all projects`);
    const projects = await this.projectRepository.findAll();
    for (const project of projects) {
      const ids = project.linkedAgentIds ?? [];
      if (ids.includes(agentId)) {
        const linkedAgentIds = ids.filter((id) => id !== agentId);
        await this.projectRepository.update(project.id as UUID, { linkedAgentIds });
      }
    }
  }
}
