import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class ListProjectMembersUseCase {
  constructor(private readonly repository: ProjectRepository) {}

  async execute(ownerId: string, projectId: string) {
    const project = await this.repository.findById(projectId);
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== ownerId) throw new ForbiddenException('Only the owner can view project members');
    return this.repository.findMembers(projectId);
  }
}
