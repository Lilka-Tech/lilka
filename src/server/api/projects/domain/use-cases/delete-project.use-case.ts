import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    @InjectPinoLogger(DeleteProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(userId: string, projectId: string, tenantId?: string): Promise<void> {
    this.logger.info(`Deleting project id=${projectId}`);
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== userId) throw new ForbiddenException('Only the owner can delete a project');
    await this.repository.delete(projectId);
    this.logger.info(`Project deleted id=${projectId}`);
  }
}
