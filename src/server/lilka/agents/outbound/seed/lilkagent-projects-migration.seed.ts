import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ProjectLilkagentSeedService } from '../../domain/services/project-lilkagent.seed.service';

/** Ensures every existing project owns a lilkagent after upgrading away from global agent seeds. */
@Injectable()
export class LilkagentProjectsMigrationSeed {
  constructor(
    @InjectPinoLogger(LilkagentProjectsMigrationSeed.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly lilkagentSeed: ProjectLilkagentSeedService,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    const projects = await this.projectRepository.findAll();
    for (const project of projects) {
      try {
        await this.lilkagentSeed.ensureForProject(project.id);
      } catch (error) {
        this.logger.error(`Failed to ensure lilkagent for project ${project.id}: ${error}`);
      }
    }
  }
}
