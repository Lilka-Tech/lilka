import { Injectable } from '@nestjs/common';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { ProjectsCatalogFileService } from '../../domain/services/projects-catalog-file.service';

/** Keeps `~/.agents/projects.yaml` aligned with the registered projects. */
@Injectable()
export class ProjectsCatalogSeed {
  constructor(
    private readonly catalog: ProjectsCatalogFileService,
    private readonly projects: ProjectRepository,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.catalog.sync(await this.projects.findAll());
  }
}
