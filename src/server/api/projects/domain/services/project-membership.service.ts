import { ForbiddenException, Injectable } from '@nestjs/common';
import { type ProjectPermission, ProjectAccessPolicy, type ProjectRole } from '../policies/project-access.policy';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class ProjectMembershipService {
  constructor(private readonly repository: ProjectRepository) {}

  async resolveRole(userId: string, projectId: string, tenantId?: string): Promise<ProjectRole | null> {
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) return null;
    if (project.ownerId === userId) return 'manager';
    const member = await this.repository.findMember(projectId, userId);
    if (!member) return null;
    return member.role as ProjectRole;
  }

  async require(userId: string, projectId: string, permission: ProjectPermission, tenantId?: string): Promise<{ role: ProjectRole }> {
    const role = await this.resolveRole(userId, projectId, tenantId);
    if (!role || !ProjectAccessPolicy.allows(role, permission)) throw new ForbiddenException('Project permission denied');
    return { role };
  }
}
