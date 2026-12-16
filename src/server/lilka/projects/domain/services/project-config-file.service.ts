import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { type ProjectSubproject, ProjectSubprojectSchema } from '@/server/shared/dotagents/dotagents-project-config.schema';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { ProjectSubproject } from '@/server/shared/dotagents/dotagents-project-config.schema';

const SubprojectsListSchema = z.array(ProjectSubprojectSchema).max(256).default([]);

/**
 * SQLite-backed store for Lilka-specific project configuration (such as
 * registered subprojects). Project metadata is never written to
 * `{project}/.agents/config.yaml`.
 */
@Injectable()
export class ProjectConfigFileService {
  constructor(@Optional() private readonly projectRepository?: ProjectRepository) {}

  async readSubprojects(project: Pick<ProjectEntity, 'id' | 'subprojects'>): Promise<ProjectSubproject[]> {
    if (Array.isArray(project.subprojects)) {
      return SubprojectsListSchema.catch([]).parse(project.subprojects);
    }
    if (project.id && this.projectRepository) {
      const persisted = await this.projectRepository.findById(project.id).catch(() => null);
      return SubprojectsListSchema.catch([]).parse(persisted?.subprojects ?? []);
    }
    return [];
  }

  async writeSubprojects(project: Pick<ProjectEntity, 'id'>, subprojects: ProjectSubproject[]): Promise<ProjectSubproject[]> {
    const validated = SubprojectsListSchema.parse(subprojects);
    if (project.id && this.projectRepository) {
      await this.projectRepository.update(project.id, { subprojects: validated });
    }
    return validated;
  }
}
