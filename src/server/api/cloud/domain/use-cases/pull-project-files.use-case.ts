import { Injectable } from '@nestjs/common';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { CloudProjectFileService, type ProjectFileManifestEntry } from '../services/cloud-project-file.service';

/**
 * Delivers the current version of each project file from the cloud source of truth (CLOUD-06).
 * Requires the `project:read` role; a non-member is denied by ProjectMembershipService (403,
 * CLOUD-09/17).
 */
@Injectable()
export class PullProjectFilesUseCase {
  constructor(
    private readonly membership: ProjectMembershipService,
    private readonly files: CloudProjectFileService,
  ) {}

  async execute(userId: string, tenantId: string, projectId: string): Promise<ProjectFileManifestEntry[]> {
    await this.membership.require(userId, projectId, 'project:read', tenantId);
    return this.files.pull(tenantId, projectId);
  }
}
