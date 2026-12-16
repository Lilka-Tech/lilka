import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { ProjectSystemOneSettings } from '@/server/shared/hooks/project-system-one-settings.schema';
import type { UUID } from '@/server/shared/types/uuid';

@Injectable()
export class ProjectSystemOneSettingsRepository {
  constructor(
    @InjectRepository(ProjectEntity)
    private readonly projects: Repository<ProjectEntity>,
  ) {}

  async findSettingsByProjectId(projectId: UUID): Promise<ProjectSystemOneSettings | null> {
    const project = await this.projects.findOneBy({ id: projectId }).catch(() => null);
    return project?.systemOneSettings ?? null;
  }
}
