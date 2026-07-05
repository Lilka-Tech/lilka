import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type UpdateProjectInput = {
  id: string;
  name?: string;
  icon?: string | null;
  image?: string | null;
  description?: string | null;
  localFolderPath?: string | null;
  recordingsTtlDays?: number | null;
};

@Injectable()
export class UpdateProjectUseCase {
  constructor(
    @InjectPinoLogger(UpdateProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(data: UpdateProjectInput): Promise<ProjectEntity> {
    if (data.name && data.name.length > 100) throw new BadRequestException('Name too long (max 100)');
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const existing = await this.projectRepository.findById(data.id);
      if (!existing) {
        this.logger.warn(`not found id=${data.id}`);
        throw new NotFoundException(`Project ${data.id} not found`);
      }

      const { id, ...fields } = data;
      const updateData: Partial<ProjectEntity> = {};

      if (fields.name !== undefined) {
        updateData.name = fields.name;
      }
      if (fields.icon !== undefined) {
        updateData.icon = fields.icon;
      }
      if (fields.image !== undefined) {
        updateData.image = fields.image;
      }
      if (fields.description !== undefined) {
        updateData.description = fields.description;
      }
      if (fields.localFolderPath !== undefined) {
        updateData.localFolderPath = fields.localFolderPath;
      }
      if (fields.recordingsTtlDays !== undefined) {
        updateData.recordingsTtlDays = fields.recordingsTtlDays;
      }

      if (Object.keys(updateData).length > 0) {
        await this.projectRepository.update(id, updateData);
      }

      const updated = await this.projectRepository.findById(id);
      if (!updated) {
        this.logger.error(`error=Project ${id} not found after update`);
        throw new NotFoundException(`Project ${id} not found after update`);
      }

      this.logger.info(`completed id=${updated.id}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
