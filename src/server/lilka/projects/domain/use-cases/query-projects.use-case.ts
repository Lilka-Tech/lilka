import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class QueryProjectsUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(): Promise<ProjectEntity[]> {
    this.logger.debug(`input=${JSON.stringify({})}`);
    try {
      const projects = (await this.projectRepository.findAll()).filter((project) => !isHomeProjectPath(project.localFolderPath));
      this.logger.debug(`completed count=${projects.length}`);
      return projects;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
