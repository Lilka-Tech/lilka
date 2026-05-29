import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type UnlinkAgencyInput = {
  projectId: string;
  agencyId: string;
};

@Injectable()
export class UnlinkAgencyFromProjectUseCase {
  constructor(
    @InjectPinoLogger(UnlinkAgencyFromProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    this.logger.setContext(UnlinkAgencyFromProjectUseCase.name);
  }

  async execute(data: UnlinkAgencyInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, agencyId: data.agencyId })}`);
    try {
      const { projectId, agencyId } = data;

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
