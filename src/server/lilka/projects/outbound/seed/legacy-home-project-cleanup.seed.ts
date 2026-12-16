import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isHomeProjectPathResolved } from '@/server/shared/helpers/git-workspace.helper';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { ProjectsCatalogFileService } from '../../domain/services/projects-catalog-file.service';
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
    @Optional() private readonly catalog?: ProjectsCatalogFileService,
  ) {}

  async runBootstrap(): Promise<void> {
    let removedAny = false;
    for (const project of await this.projects.findAll()) {
      if (!(await isHomeProjectPathResolved(project.localFolderPath))) continue;
      // Best-effort cleanup: a project still referenced by durable rows must
      // never abort the whole server bootstrap.
      try {
        await this.deleteProject.execute(project.id);
        removedAny = true;
      } catch (error) {
        this.logger.warn(`Keeping home project ${project.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (removedAny && this.catalog) {
      await this.catalog.sync(await this.projects.findAll()).catch((error) => {
        this.logger.warn(`Could not sync projects catalog after home cleanup: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }
}
