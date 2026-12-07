import { Injectable } from '@nestjs/common';
import { CloudProjectMembershipContract, CloudSharingEntitlementContract } from '../contracts/cloud-project-access.contract';
import { CloudProjectFileService, type FileInput, type PushResult } from '../services/cloud-project-file.service';
import { CloudProjectAuditPort } from './cloud-project-audit.port';
import { assertNoSecretFiles } from './project-file-secret.guard';

/**
 * Pushes a single file change (CLOUD-07/08/14/15). Requires the `resources:write` role. Secret
 * values are never written as files (CLOUD-04). An accepted write and a rejected conflict each
 * record a `cloud_audit_event`.
 */
@Injectable()
export class PushProjectFilesUseCase {
  constructor(
    private readonly membership: CloudProjectMembershipContract,
    private readonly files: CloudProjectFileService,
    private readonly audit: CloudProjectAuditPort,
    private readonly entitlement: CloudSharingEntitlementContract,
  ) {}

  async execute(userId: string, tenantId: string, projectId: string, file: FileInput, baseVersion: number): Promise<PushResult> {
    await this.membership.require(userId, projectId, 'resources:write', tenantId);
    await this.entitlement.require(tenantId, 'cloud_sharing');
    assertNoSecretFiles([file]);
    const result = await this.files.push(tenantId, projectId, file, baseVersion);
    await this.audit.record({
      tenantId,
      projectId,
      actorId: userId,
      action: result.status === 'ok' ? 'cloud_project.push_accepted' : 'cloud_project.push_conflict',
      details: { path: file.path, baseVersion, version: result.version },
    });
    return result;
  }
}
