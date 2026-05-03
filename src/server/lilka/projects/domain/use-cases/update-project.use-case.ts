import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { ProjectDto, type UpdateProjectInput } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { UpdateProjectInput };

@Injectable()
export class UpdateProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    this.logger.setContext(UpdateProjectUseCase.name);
  }

  async execute(data: UpdateProjectInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const parseResult = ProjectDto.UpdateInput.safeParse(data);
      if (!parseResult.success) {
        this.logger.warn(`validation error=${parseResult.error.message}`);
        throw new BadRequestException(parseResult.error.message);
      }

      const existing = await this.projectRepository.findById(parseResult.data.id);
      if (!existing) {
        this.logger.warn(`not found id=${parseResult.data.id}`);
        throw new NotFoundException(`Project ${parseResult.data.id} not found`);
      }

      const { id, ...fields } = parseResult.data;
      const updateData: Partial<ProjectEntity> = {};

      if (fields.name !== undefined) {
        updateData.name = fields.name;
      }
      if (fields.emoji !== undefined) {
        updateData.emoji = fields.emoji;
      }
      if (fields.description !== undefined) {
        updateData.description = fields.description;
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
