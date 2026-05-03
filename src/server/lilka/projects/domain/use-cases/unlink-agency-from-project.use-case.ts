import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { ProjectDto, type UnlinkAgencyInput } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { UnlinkAgencyInput };

@Injectable()
export class UnlinkAgencyFromProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    this.logger.setContext(UnlinkAgencyFromProjectUseCase.name);
  }

  async execute(data: UnlinkAgencyInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, agencyId: data.agencyId })}`);
    try {
      const parseResult = ProjectDto.UnlinkAgencyInput.safeParse(data);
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

      const linkedAgencyIds = (existing.linkedAgencyIds ?? (existing.linkedAgencyId ? [existing.linkedAgencyId] : [])).filter((id) => id !== agencyId);
      await this.projectRepository.update(projectId, { linkedAgencyIds, linkedAgencyId: linkedAgencyIds[0] ?? null });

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
