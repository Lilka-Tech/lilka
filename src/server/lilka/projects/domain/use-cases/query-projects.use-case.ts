import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { EnsureDefaultProjectUseCase } from './ensure-default-project.use-case';

@Injectable()
export class QueryProjectsUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly ensureDefaultProject: EnsureDefaultProjectUseCase,
  ) {}

  async execute(): Promise<ProjectEntity[]> {
    this.logger.debug(`input=${JSON.stringify({})}`);
    try {
      await this.ensureDefaultProject.execute();
      const projects = await this.projectRepository.findAll();
      this.logger.debug(`completed count=${projects.length}`);
      return projects;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
