import { Injectable, NotFoundException } from '@nestjs/common';
import { CloudProjectMembershipContract } from '../contracts/cloud-project-access.contract';
import { CloudAppActivationRepository } from '../repositories/cloud-app-activation.repository';
import { CloudAppRevisionRepository } from '../repositories/cloud-app-revision.repository';

@Injectable()
export class CloudAppActivationService {
  constructor(
    private readonly activation: CloudAppActivationRepository,
    private readonly revisions: CloudAppRevisionRepository,
    private readonly membership: CloudProjectMembershipContract,
  ) {}

  async setPolicy(tenantId: string, appId: string, actorId: string, approverIds: string[]) {
    await this.requireManager(tenantId, appId, actorId);
    await this.activation.setPolicy(tenantId, appId, actorId, approverIds);
  }

  approve(tenantId: string, appId: string, revisionId: string, actorId: string) {
    return this.activation.approve(tenantId, appId, revisionId, actorId);
  }

  async activate(tenantId: string, appId: string, revisionId: string, actorId: string) {
    await this.requireManager(tenantId, appId, actorId);
    await this.activation.activate(tenantId, appId, revisionId, actorId);
  }

  private async requireManager(tenantId: string, appId: string, actorId: string) {
    const projectId = await this.revisions.projectForApp(tenantId, appId);
    if (!projectId) throw new NotFoundException('Cloud app not found');
    await this.membership.require(actorId, projectId, 'project:manage', tenantId);
  }
}
