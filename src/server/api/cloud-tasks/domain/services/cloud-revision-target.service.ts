import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CloudArtifactEntity, CloudDeploymentRevisionEntity } from '@/server/api/cloud/domain/entities/cloud-execution.entity';

@Injectable()
export class CloudRevisionTargetService {
  constructor(
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudArtifactEntity) private readonly artifacts: Repository<CloudArtifactEntity>,
  ) {}

  async resolveAgencyId(tenantId: string, deploymentRevisionId: string): Promise<string> {
    const revision = await this.revisions.findOneBy({ id: deploymentRevisionId, tenantId });
    if (!revision || revision.targetKind !== 'agency') throw new BadRequestException('Deployment revision must target an agency');
    const artifact = await this.artifacts.findOneBy({ digest: revision.artifactDigest });
    const target = (artifact?.manifest as { target?: { kind?: string; id?: string } } | undefined)?.target;
    if (target?.kind !== 'agency' || !target.id) throw new BadRequestException('Deployment artifact does not reference an agency');
    return target.id;
  }
}
