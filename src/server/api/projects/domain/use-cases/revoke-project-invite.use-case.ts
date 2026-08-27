import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class RevokeProjectInviteUseCase {
  constructor(private readonly repository: ProjectRepository) {}

  async execute(ownerId: string, projectId: string, inviteId: string, tenantId?: string): Promise<void> {
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== ownerId) throw new ForbiddenException('Only the owner can manage project invites');
    if (!(await this.repository.revokeInvite(projectId, inviteId, new Date()))) throw new NotFoundException('Invite not found');
  }
}
