import { ProjectSnapshotUnitOfWorkContract } from '../contracts/project-snapshot-unit-of-work.contract';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { AgencyLookupContract } from '../contracts/agency-lookup.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type LinkAgencyInput = {
  projectId: string;
  agencyId: string;
};

@Injectable()
export class LinkAgencyToProjectUseCase {
  constructor(
    @InjectPinoLogger(LinkAgencyToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agencyLookupContract: AgencyLookupContract,
    @Optional() private readonly agencies?: AgencyRepository,
    @Optional() private readonly unitOfWork?: ProjectSnapshotUnitOfWorkContract,
  ) {}

  async execute(data: LinkAgencyInput): Promise<ProjectEntity> {
    return this.unitOfWork ? this.unitOfWork.run(this, (tx) => tx.link(data)) : this.link(data);
  }

  private async link(data: LinkAgencyInput): Promise<ProjectEntity> {
    this.logger.debug(`input=${JSON.stringify({ projectId: data.projectId, agencyId: data.agencyId })}`);
    try {
      const { projectId, agencyId } = data;

      const existing = await this.projectRepository.findById(projectId);
      if (!existing) {
        this.logger.warn(`project not found id=${projectId}`);
        throw new NotFoundException(`Project ${projectId} not found`);
      }

      const agency = await this.agencyLookupContract.findAgencyById(agencyId);
      if (!agency) {
        this.logger.warn(`agency not found id=${agencyId}`);
        throw new NotFoundException(`Agency ${agencyId} not found`);
      }

      if (agency.projectId && agency.projectId !== projectId) {
        throw new ConflictException(`Agency ${agencyId} belongs to another project and must be copied instead of linked`);
      }

      const foreign = (await this.projectRepository.findAll()).find(
        (project) => project.id !== projectId && (project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : [])).includes(agencyId),
      );
      if (foreign) throw new ConflictException('Agency is already linked to another project and must be copied instead');
      if (!agency.projectId && this.agencies) await this.agencies.update(agencyId as UUID, { projectId: projectId as UUID });

      const linkedAgencyIds = Array.from(new Set([...(existing.linkedAgencyIds ?? (existing.linkedAgencyId ? [existing.linkedAgencyId] : [])), agencyId]));
      await this.projectRepository.update(projectId, { linkedAgencyIds, linkedAgencyId: agencyId });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        this.logger.error(`error=Project ${projectId} not found after update`);
        throw new NotFoundException(`Project ${projectId} not found after update`);
      }

      this.logger.debug(`completed projectId=${projectId} linkedAgencyIds=${linkedAgencyIds.length}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
