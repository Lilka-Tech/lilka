import { Injectable, NotFoundException } from '@nestjs/common';
import { CloudProjectMembershipContract } from '../contracts/cloud-project-access.contract';
import { CloudAppAuditRepository } from '../repositories/cloud-app-audit.repository';
import { CloudAppRevisionRepository } from '../repositories/cloud-app-revision.repository';

@Injectable()
export class CloudAppAuditService {
  constructor(
    private readonly revisions: CloudAppRevisionRepository,
    private readonly audit: CloudAppAuditRepository,
    private readonly membership: CloudProjectMembershipContract,
  ) {}

  async list(tenantId: string, userId: string, appId: string, limit: number, revisionId?: string) {
    const projectId = await this.revisions.projectForApp(tenantId, appId);
    if (!projectId) throw new NotFoundException('Cloud app not found');
    await this.membership.require(userId, projectId, 'project:read', tenantId);
    const entries = await this.audit.list(tenantId, appId, limit, revisionId);
    return entries.map((entry) => ({ ...entry, occurredAt: entry.occurredAt.toISOString() }));
  }
}
