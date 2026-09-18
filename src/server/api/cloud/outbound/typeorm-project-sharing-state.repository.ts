import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ProjectSharingStateEntity } from '../domain/entities/project-sharing-state.entity';
import { ProjectSharingStateRepository, type ProjectSharingStateSnapshot } from '../domain/services/cloud-project-sharing-lifecycle.service';

function toSnapshot(entity: ProjectSharingStateEntity): ProjectSharingStateSnapshot {
  return {
    projectId: entity.projectId,
    tenantId: entity.tenantId,
    status: entity.status,
    readOnlySince: entity.readOnlySince,
    retentionEndsAt: entity.retentionEndsAt,
  };
}

@Injectable()
export class TypeOrmProjectSharingStateRepository extends ProjectSharingStateRepository {
  constructor(
    @InjectRepository(ProjectSharingStateEntity)
    private readonly states: Repository<ProjectSharingStateEntity>,
  ) {
    super();
  }

  async find(projectId: string): Promise<ProjectSharingStateSnapshot | null> {
    const found = await this.states.findOne({ where: { projectId } });
    return found ? toSnapshot(found) : null;
  }

  async upsert(state: ProjectSharingStateSnapshot): Promise<ProjectSharingStateSnapshot> {
    const saved = await this.states.save(this.states.create(state));
    return toSnapshot(saved);
  }
}
