import { Injectable } from '@nestjs/common';
import { CloudProjectMembershipContract, type CloudProjectMinRole } from '../contracts/cloud-project-membership.contract';

export type { CloudProjectMinRole } from '../contracts/cloud-project-membership.contract';

@Injectable()
export class CloudProjectAuthService {
  constructor(private readonly membership: CloudProjectMembershipContract) {}

  assertValidProjectId(projectId: string): void {
    this.membership.assertValidProjectId(projectId);
  }

  async assertProjectInTenant(tenantId: string, projectId: string): Promise<void> {
    await this.membership.assertProjectInTenant(tenantId, projectId);
  }

  async assertProjectMember(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId?: string): Promise<void> {
    await this.membership.assertProjectMember(userId, projectId, minRole, tenantId);
  }

  async assertRunProjectAccess(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId: string): Promise<void> {
    await this.membership.assertRunProjectAccess(userId, projectId, minRole, tenantId);
  }

  async listMemberProjectIds(userId: string, tenantId: string): Promise<Set<string>> {
    return this.membership.listMemberProjectIds(userId, tenantId);
  }
}
