import { ForbiddenException, Injectable } from '@nestjs/common';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { type ProjectMemberInfo, ProjectMemberLookupContract } from '../contracts/project-member-lookup.contract';
import type { MemberRole } from '../types/member-role.type';

const ROLE_HIERARCHY: Record<MemberRole, number> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

@Injectable()
export class ProjectAuthorizationService {
  constructor(private readonly memberLookup: ProjectMemberLookupContract) {}

  async checkPermission(
    projectId: string,
    userId: string,
    requiredRole: MemberRole,
  ): Promise<Result<ProjectMemberInfo>> {
    const member = await this.memberLookup.findMember(projectId, userId);

    if (!member) {
      return ResultHelper.fail(new ForbiddenException('Acesso negado: permissão insuficiente para esta operação'));
    }

    if (ROLE_HIERARCHY[member.role] >= ROLE_HIERARCHY[requiredRole]) {
      return ResultHelper.ok(member);
    }

    return ResultHelper.fail(new ForbiddenException('Acesso negado: permissão insuficiente para esta operação'));
  }

  async requireRole(projectId: string, userId: string, minimumRole: MemberRole): Promise<void> {
    const [, error] = await this.checkPermission(projectId, userId, minimumRole);

    if (error) {
      throw error;
    }
  }
}
