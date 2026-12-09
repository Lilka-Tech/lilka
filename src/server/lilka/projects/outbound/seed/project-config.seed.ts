import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ProjectConfigFileService } from '../../domain/services/project-config-file.service';

/** Applies `.agents/config.yaml` from the project checkout into SQLite on boot. */
@Injectable()
export class ProjectConfigSeed implements OnApplicationBootstrap {
  constructor(private readonly config: ProjectConfigFileService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.config.reconcileAll();
  }
}
