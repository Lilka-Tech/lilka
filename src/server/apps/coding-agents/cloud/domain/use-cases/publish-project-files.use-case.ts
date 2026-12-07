import { BadRequestException, Injectable } from '@nestjs/common';
import { CloudProjectMembershipContract, CloudSharingEntitlementContract } from '../contracts/cloud-project-access.contract';
import { CloudProjectFileService, type FileInput, type PublishResult } from '../services/cloud-project-file.service';
import { CloudProjectAuditPort } from './cloud-project-audit.port';
import { assertNoSecretFiles } from './project-file-secret.guard';

/**
 * Publishes a project's files to the Lilka Cloud (CLOUD-01/04/14). Requires the `cloud_sharing`
 * capability (Pro, CLOUD-02) and the `project:manage` role. Secret values are never written as
 * files (CLOUD-04). Records a `cloud_audit_event`.
 */
@Injectable()
export class PublishProjectFilesUseCase {
  constructor(
    private readonly entitlement: CloudSharingEntitlementContract,
    private readonly membership: CloudProjectMembershipContract,
    private readonly files: CloudProjectFileService,
    private readonly audit: CloudProjectAuditPort,
  ) {}

  async execute(userId: string, tenantId: string, projectId: string, inputs: FileInput[]): Promise<PublishResult> {
    await this.entitlement.require(tenantId, 'cloud_sharing');
    await this.membership.require(userId, projectId, 'project:manage', tenantId);
    assertNoSecretFiles(inputs);
    if (inputs.length === 0) throw new BadRequestException('At least one file is required to publish');
    const result = await this.files.publish(tenantId, projectId, inputs);
    await this.audit.record({ tenantId, projectId, actorId: userId, action: 'cloud_project.published', details: { files: result.files.length } });
    return result;
  }
}
