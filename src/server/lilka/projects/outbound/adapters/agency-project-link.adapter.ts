import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectAgencyLinkContract } from '@/server/lilka/agencies/domain/contracts/project-agency-link.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class AgencyProjectLinkAdapter extends ProjectAgencyLinkContract {
  constructor(
    @InjectPinoLogger(AgencyProjectLinkAdapter.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    super();
  }

  async linkAgencyToProject(projectId: UUID, agencyId: UUID): Promise<void> {
    this.logger.info(`Auto-linking agency ${agencyId} to project ${projectId}`);
    const project = await this.projectRepository.findById(projectId);
    if (!project) return;
    const linkedAgencyIds = Array.from(new Set([...(project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : [])), agencyId]));
    await this.projectRepository.update(projectId, { linkedAgencyIds, linkedAgencyId: agencyId });
  }

  async unlinkAgencyFromAllProjects(agencyId: UUID): Promise<void> {
    this.logger.info(`Unlinking agency ${agencyId} from all projects`);
    const projects = await this.projectRepository.findAll();
    for (const project of projects) {
      const ids = project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : []);
      if (ids.includes(agencyId)) {
        const linkedAgencyIds = ids.filter((id) => id !== agencyId);
        await this.projectRepository.update(project.id as UUID, { linkedAgencyIds, linkedAgencyId: linkedAgencyIds[0] ?? null });
      }
    }
  }
}
