import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CloudProjectFileStorePort } from '../cloud-project-file.port';
import { CloudProjectMembershipContract } from '../contracts/cloud-project-access.contract';
import type { CloudModulePublishInput } from '../dtos/cloud-app-revision.dto';
import { CloudAppModuleRepository } from '../repositories/cloud-app-module.repository';
import { assertNoSecretFiles } from '../use-cases/project-file-secret.guard';

@Injectable()
export class CloudAppModuleService {
  constructor(
    private readonly modules: CloudAppModuleRepository,
    private readonly membership: CloudProjectMembershipContract,
    private readonly files: CloudProjectFileStorePort,
  ) {}

  async publish(tenantId: string, userId: string, input: CloudModulePublishInput) {
    await this.membership.require(userId, input.projectId, 'project:manage', tenantId);
    assertNoSecretFiles(input.files);
    return this.modules.publish(tenantId, input);
  }

  async share(tenantId: string, versionId: string, recipientTenantId: string) {
    await this.modules.share(tenantId, versionId, recipientTenantId);
  }

  async resolve(tenantId: string, userId: string, appId: string, revisionId: string, name: string, path?: string) {
    const resolved = await this.modules.activeModule(tenantId, appId, revisionId, name);
    if (!resolved) throw new NotFoundException('Module is unavailable on this active app revision');
    await this.membership.require(userId, resolved.projectId, 'project:read', tenantId);
    const { versionId, digest, configuration, files } = resolved.module;
    let contents: string | null = null;
    if (path !== undefined) {
      const file = files.find((entry) => entry.path === path);
      if (!file) throw new NotFoundException('Module file not found');
      if (!this.files) throw new ServiceUnavailableException('Cloud project file storage is unavailable');
      contents = Buffer.from(await this.files.read(file, tenantId)).toString('base64');
    }
    return { versionId, digest, configuration, files: files.map(({ path, checksum, size }) => ({ path, checksum, size })), contents };
  }
}
