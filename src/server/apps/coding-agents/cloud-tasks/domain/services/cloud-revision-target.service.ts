import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
} from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';

@Injectable()
export class CloudRevisionTargetService {
  constructor(
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudDeploymentEntity) private readonly deployments: Repository<CloudDeploymentEntity>,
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

  async resolveActiveDeploymentForAgency(tenantId: string, agencyId: string): Promise<string> {
    const row = await this.deployments
      .createQueryBuilder('deployment')
      .innerJoin(CloudDeploymentRevisionEntity, 'revision', 'revision.id = deployment.activeRevisionId')
      .innerJoin(CloudArtifactEntity, 'artifact', 'artifact.digest = revision.artifactDigest')
      .where('deployment.tenantId = :tenantId', { tenantId })
      .andWhere('deployment.status = :status', { status: 'active' })
      .andWhere('revision.targetKind = :targetKind', { targetKind: 'agency' })
      .andWhere("artifact.manifest->'target'->>'id' = :agencyId", { agencyId })
      .select('deployment.id', 'deploymentId')
      .orderBy('deployment.updatedAt', 'DESC')
      .limit(1)
      .getRawOne<{ deploymentId: string }>();

    if (!row?.deploymentId) {
      throw new BadRequestException('No active cloud deployment found for agency');
    }

    return row.deploymentId;
  }
}
