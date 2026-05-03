import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AgencyLookupContract } from '../contracts/agency-lookup.contract';
import { type LinkAgencyInput, ProjectDto } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { LinkAgencyInput };

@Injectable()
export class LinkAgencyToProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agencyLookupContract: AgencyLookupContract,
  ) {
    this.logger.setContext(LinkAgencyToProjectUseCase.name);
  }

  async execute(data: LinkAgencyInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, agencyId: data.agencyId })}`);
    try {
      const parseResult = ProjectDto.LinkAgencyInput.safeParse(data);
      if (!parseResult.success) {
        this.logger.warn(`validation error=${parseResult.error.message}`);
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, agencyId } = parseResult.data;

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

      const linkedAgencyIds = Array.from(new Set([...(existing.linkedAgencyIds ?? (existing.linkedAgencyId ? [existing.linkedAgencyId] : [])), agencyId]));
      await this.projectRepository.update(projectId, { linkedAgencyIds, linkedAgencyId: agencyId });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        this.logger.error(`error=Project ${projectId} not found after update`);
        throw new NotFoundException(`Project ${projectId} not found after update`);
      }

      this.logger.info(`completed projectId=${projectId} linkedAgencyIds=${linkedAgencyIds.length}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
