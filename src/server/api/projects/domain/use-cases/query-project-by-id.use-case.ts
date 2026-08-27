import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class QueryProjectByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, projectId: string, tenantId?: string): Promise<ProjectEntity> {
    this.logger.info(`Querying project id=${projectId}`);
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');

    const member = await this.repository.findMember(projectId, userId);
    if (!member) throw new NotFoundException('Not a member of this project');

    return project;
  }
}
