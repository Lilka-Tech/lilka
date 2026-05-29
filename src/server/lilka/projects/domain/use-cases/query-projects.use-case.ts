import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class QueryProjectsUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {
    this.logger.setContext(QueryProjectsUseCase.name);
  }

  async execute(): Promise<ProjectEntity[]> {
    this.logger.info(`input=${JSON.stringify({})}`);
    try {
      const projects = await this.projectRepository.findAll();
      this.logger.info(`completed count=${projects.length}`);
      return projects;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
