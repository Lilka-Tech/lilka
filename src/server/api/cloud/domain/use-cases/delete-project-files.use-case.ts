import { Injectable } from '@nestjs/common';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { CloudProjectFileStorePort } from '../cloud-project-file.port';
import { CloudProjectFileRepository } from '../repositories/cloud-project-file.repository';
import { CloudProjectAuditPort } from './cloud-project-audit.port';

/**
 * Deletes a project's files from the cloud on an explicit Manager request (CLOUD-13/14). Requires
 * the `project:manage` role. Blobs are removed from the store, rows from the repository, and the
 * deletion records a `cloud_audit_event`.
 */
@Injectable()
export class DeleteProjectFilesUseCase {
  constructor(
    private readonly membership: ProjectMembershipService,
    private readonly repository: CloudProjectFileRepository,
    private readonly store: CloudProjectFileStorePort,
    private readonly audit: CloudProjectAuditPort,
  ) {}

  async execute(userId: string, tenantId: string, projectId: string): Promise<{ deleted: number }> {
    await this.membership.require(userId, projectId, 'project:manage', tenantId);
    const files = await this.repository.listByProject(projectId);
    for (const file of files) await this.store.delete(file.objectKey, tenantId);
    await this.repository.deleteAllByProject(projectId);
    await this.audit.record({ tenantId, projectId, actorId: userId, action: 'cloud_project.deleted', details: { files: files.length } });
    return { deleted: files.length };
  }
}
