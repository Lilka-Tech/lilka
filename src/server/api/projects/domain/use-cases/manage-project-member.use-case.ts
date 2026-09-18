import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ProjectRole } from '../policies/project-access.policy';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class ManageProjectMemberUseCase {
  constructor(private readonly repository: ProjectRepository) {}

  private async assertOwner(ownerId: string, projectId: string, tenantId?: string) {
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== ownerId) throw new ForbiddenException('Only the owner can manage project members');
    return project;
  }

  async setRole(ownerId: string, projectId: string, memberId: string, role: 'admin' | 'editor' | 'viewer', tenantId?: string): Promise<void> {
    await this.assertOwner(ownerId, projectId, tenantId);
    if (memberId === ownerId) throw new BadRequestException('The owner role cannot be changed');
    // Bridged during migration (T3); replaced by role-based enforcement in T5.
    if (!(await this.repository.updateMemberRole(projectId, memberId, role as unknown as ProjectRole))) throw new NotFoundException('Member not found');
  }

  async remove(ownerId: string, projectId: string, memberId: string, tenantId?: string): Promise<void> {
    await this.assertOwner(ownerId, projectId, tenantId);
    if (memberId === ownerId) throw new BadRequestException('The owner cannot be removed');
    if (!(await this.repository.removeMember(projectId, memberId))) throw new NotFoundException('Member not found');
  }
}
