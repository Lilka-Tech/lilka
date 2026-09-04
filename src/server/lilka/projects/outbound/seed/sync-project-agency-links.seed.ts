import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { ProjectAgencyLinkContract } from '@/server/lilka/agencies/domain/contracts/project-agency-link.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../../domain/repositories/project.repository';

/**
 * Repairs project.linkedAgencyIds for agencies that already belong to the
 * project workspace (agency.projectId) but were never linked for Broker/Work.
 */
@Injectable()
export class SyncProjectAgencyLinksSeed implements OnModuleInit {
  constructor(
    @InjectPinoLogger(SyncProjectAgencyLinksSeed.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agencyRepository: AgencyRepository,
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract: ProjectAgencyLinkContract,
  ) {}

  async onModuleInit(): Promise<void> {
    const projects = await this.projectRepository.findAll({ limit: 500 });
    let repaired = 0;

    for (const project of projects) {
      const ownedAgencies = await this.agencyRepository.findByProjectId(project.id as UUID);
      if (ownedAgencies.length === 0) continue;

      const linked = new Set(project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : []));
      for (const agency of ownedAgencies) {
        if (linked.has(agency.id)) continue;
        await this.projectAgencyLinkContract.linkAgencyToProject(project.id as UUID, agency.id as UUID);
        linked.add(agency.id);
        repaired += 1;
      }
    }

    if (repaired > 0) {
      this.logger.info(`Repaired ${repaired} missing project↔agency link(s) for Broker/Work surfaces`);
    }
  }
}
