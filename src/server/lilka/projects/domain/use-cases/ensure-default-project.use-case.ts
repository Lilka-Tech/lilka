import * as os from 'node:os';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectSystemSeedContract } from '../contracts/project-system-seed.contract';
import { ProjectRepository } from '../repositories/project.repository';

/**
 * Ensures a "home" project always exists, pointing to the user's home directory.
 * If the project was deleted or doesn't exist, it is silently recreated.
 * The project name defaults to the OS username (e.g. "caleul").
 * The user can rename/edit the project freely — it is identified by localFolderPath.
 */
@Injectable()
export class EnsureDefaultProjectUseCase {
  constructor(
    @InjectPinoLogger(EnsureDefaultProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    @Optional() private readonly systemSeed?: ProjectSystemSeedContract,
  ) {}

  async execute(): Promise<ProjectEntity> {
    const homePath = os.homedir();
    await this.projectRepository.clearAllEmojis();
    const projects = await this.projectRepository.findAll();
    const homeProject = projects.find((p) => p.localFolderPath === homePath);

    if (homeProject) {
      if (homeProject.description === `Projeto padrão — ${homePath}`) {
        homeProject.description = `Default project — ${homePath}`;
        await this.projectRepository.update(homeProject.id, { description: homeProject.description });
      }
      return homeProject;
    }

    const username = os.userInfo().username || 'Home';
    this.logger.info(`No home project found — creating default for "${username}" at ${homePath}`);

    const created = await this.projectRepository.create({
      name: username,
      description: `Default project — ${homePath}`,
      localFolderPath: homePath,
    });

    this.logger.info(`Default home project created id=${created.id}`);
    try {
      await this.systemSeed?.seedForProject(created.id);
    } catch (error) {
      this.logger.error(`Failed to seed lilkagent for default project ${created.id}: ${error}`);
    }
    return created;
  }
}
