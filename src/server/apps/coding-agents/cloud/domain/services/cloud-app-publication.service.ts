import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CloudProjectMembershipContract } from '../contracts/cloud-project-access.contract';
import type { CloudAppRevisionInput } from '../dtos/cloud-app-revision.dto';
import { CloudAppRevisionRepository } from '../repositories/cloud-app-revision.repository';
import { assertNoSecretFiles } from '../use-cases/project-file-secret.guard';
import { CloudAppComposition } from './cloud-app-composition';

@Injectable()
export class CloudAppPublicationService {
  constructor(
    private readonly revisions: CloudAppRevisionRepository,
    private readonly membership: CloudProjectMembershipContract,
  ) {}

  async create(tenantId: string, actorId: string, projectId: string, name: string) {
    await this.membership.require(actorId, projectId, 'project:manage', tenantId);
    return this.revisions.createApp(tenantId, projectId, name);
  }

  async read(tenantId: string, actorId: string, appId: string, revisionId?: string, path?: string) {
    const projectId = await this.revisions.projectForApp(tenantId, appId);
    if (!projectId) throw new NotFoundException('Cloud app not found');
    await this.membership.require(actorId, projectId, 'project:read', tenantId);
    return this.revisions.read(tenantId, appId, revisionId, path);
  }

  async publish(tenantId: string, actorId: string, input: CloudAppRevisionInput) {
    const projectId = await this.revisions.projectForApp(tenantId, input.appId);
    if (!projectId) throw new NotFoundException('Cloud app not found');
    await this.membership.require(actorId, projectId, 'project:manage', tenantId);
    let composition: ReturnType<typeof CloudAppComposition.create>;
    try {
      composition = CloudAppComposition.create(input);
    } catch {
      throw new BadRequestException('Invalid cloud app composition');
    }
    assertNoSecretFiles(composition.manifest.files);
    return this.revisions.publish(tenantId, actorId, projectId, composition.digest, composition.manifest);
  }
}
