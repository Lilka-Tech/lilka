import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '@/server/api/projects/domain/repositories/project.repository';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { CloudProjectMembershipContract, type CloudProjectMinRole } from '../domain/contracts/cloud-project-membership.contract';

const ROLE_RANK: Record<string, number> = {
  manager: 4,
  non_manager: 2,
};

@Injectable()
export class TypeOrmCloudProjectMembershipAdapter extends CloudProjectMembershipContract {
  constructor(private readonly projects: ProjectRepository) {
    super();
  }

  assertValidProjectId(projectId: string): void {
    const parsed = UuidSchema.safeParse(projectId);
    if (!parsed.success) throw new BadRequestException('projectId must be a valid api_project UUID');
  }

  async assertProjectInTenant(tenantId: string, projectId: string): Promise<void> {
    this.assertValidProjectId(projectId);
    const project = await this.projects.findById(projectId, tenantId);
    if (!project) throw new BadRequestException('Project not found for tenant');
  }

  async assertProjectMember(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId?: string): Promise<void> {
    this.assertValidProjectId(projectId);
    const project = await this.projects.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');

    const member = await this.projects.findMember(projectId, userId);
    if (!member) throw new ForbiddenException('Not a member of this project');
    if (!roleMeetsMinimum(member.role, minRole)) throw new ForbiddenException('Insufficient project role');
  }

  async assertRunProjectAccess(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId: string): Promise<void> {
    if (userId.startsWith('api-key:')) {
      await this.assertProjectInTenant(tenantId, projectId);
      return;
    }
    await this.assertProjectMember(userId, projectId, minRole, tenantId);
  }

  async listMemberProjectIds(userId: string, tenantId: string): Promise<Set<string>> {
    const projects = await this.projects.findByMemberId(userId, tenantId);
    return new Set(projects.map((project) => project.id));
  }
}

function roleMeetsMinimum(role: string, minRole: CloudProjectMinRole): boolean {
  const requiredRank = minRole === 'editor' ? ROLE_RANK.manager : ROLE_RANK.non_manager;
  return (ROLE_RANK[role] ?? 0) >= requiredRank;
}
