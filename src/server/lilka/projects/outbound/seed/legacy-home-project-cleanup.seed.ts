import { homedir } from 'node:os';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';

/**
 * v0 cleanup: the old "Default/Home" project pointed at the user's home so
 * `~/.agents` acted as its harness. `~/.agents` is now the global profile and
 * the home folder is not a project, so the legacy row is removed. Conversations
 * are unbound by the regular project deletion flow; files under `~/.agents` are
 * not touched.
 */
@Injectable()
export class LegacyHomeProjectCleanupSeed {
  constructor(
    @InjectPinoLogger(LegacyHomeProjectCleanupSeed.name) private readonly logger: PinoLogger,
    private readonly projects: ProjectRepository,
    private readonly deleteProject: DeleteProjectUseCase,
  ) {}

  async runBootstrap(): Promise<void> {
    const home = homedir();
    for (const project of await this.projects.findAll()) {
      if (project.localFolderPath !== home) continue;
      // Best-effort cleanup: a project still referenced by durable rows must
      // never abort the whole server bootstrap.
      try {
        await this.deleteProject.execute(project.id);
      } catch (error) {
        this.logger.warn(`Keeping home project ${project.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
