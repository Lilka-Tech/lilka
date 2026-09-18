import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { ProjectRole } from '../policies/project-access.policy';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectMembershipService } from '../services/project-membership.service';

@Injectable()
export class ManageProjectMemberUseCase {
  constructor(
    private readonly repository: ProjectRepository,
    private readonly membership: ProjectMembershipService,
  ) {}

  async setRole(actorUserId: string, projectId: string, memberId: string, role: ProjectRole, tenantId?: string): Promise<void> {
    await this.membership.require(actorUserId, projectId, 'members:manage', tenantId);
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (memberId === project.ownerId) throw new BadRequestException('The owner role cannot be changed');
    if (role === 'non_manager') await this.assertNotLastManager(projectId, memberId);
    if (!(await this.repository.updateMemberRole(projectId, memberId, role))) throw new NotFoundException('Member not found');
  }

  async remove(actorUserId: string, projectId: string, memberId: string, tenantId?: string): Promise<void> {
    await this.membership.require(actorUserId, projectId, 'members:manage', tenantId);
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (memberId === project.ownerId) throw new BadRequestException('The owner cannot be removed');
    if (!(await this.repository.removeMember(projectId, memberId))) throw new NotFoundException('Member not found');
  }

  private async assertNotLastManager(projectId: string, memberId: string): Promise<void> {
    const members = await this.repository.findMembers(projectId);
    const managers = members.filter((member) => member.role === 'manager');
    if (managers.length === 1 && managers[0]?.userId === memberId) {
      throw new BadRequestException('The project must keep a Manager');
    }
  }
}
