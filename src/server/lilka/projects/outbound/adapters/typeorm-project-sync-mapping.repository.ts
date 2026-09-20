import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProjectSyncMappingEntity } from '../../domain/entities/project-sync-mapping.entity';
import { ProjectSyncMappingRepository, type UpsertProjectSyncMappingInput } from '../../domain/repositories/project-sync-mapping.repository';

@Injectable()
export class TypeOrmProjectSyncMappingRepository extends ProjectSyncMappingRepository {
  constructor(
    @InjectRepository(ProjectSyncMappingEntity)
    private readonly repo: Repository<ProjectSyncMappingEntity>,
  ) {
    super();
  }

  findByProjectId(projectId: string): Promise<ProjectSyncMappingEntity[]> {
    return this.repo.find({ where: { projectId }, order: { updatedAt: 'DESC' } });
  }

  findByHarnessRef(projectId: string, harnessRef: string): Promise<ProjectSyncMappingEntity | null> {
    return this.repo.findOne({ where: { projectId, harnessRef } });
  }

  findByLocalId(projectId: string, entityType: UpsertProjectSyncMappingInput['entityType'], localId: string): Promise<ProjectSyncMappingEntity | null> {
    return this.repo.findOne({ where: { projectId, entityType, localId } });
  }

  async upsert(input: UpsertProjectSyncMappingInput): Promise<ProjectSyncMappingEntity> {
    return runSerializedRepositoryWrite(this.repo, () => this.upsertOwned(input));
  }

  private async upsertOwned(input: UpsertProjectSyncMappingInput): Promise<ProjectSyncMappingEntity> {
    const existing =
      (await this.findByHarnessRef(input.projectId, input.harnessRef)) ??
      (input.localId ? await this.findByLocalId(input.projectId, input.entityType, input.localId) : null);

    if (existing) {
      await this.repo.update(existing.id, {
        entityType: input.entityType,
        harnessRef: input.harnessRef,
        localId: input.localId ?? existing.localId ?? null,
        remoteRef: input.remoteRef === undefined ? existing.remoteRef : input.remoteRef,
      });
      return (await this.repo.findOneBy({ id: existing.id })) as ProjectSyncMappingEntity;
    }

    return this.repo.save(
      this.repo.create({
        projectId: input.projectId,
        entityType: input.entityType,
        harnessRef: input.harnessRef,
        localId: input.localId ?? null,
        remoteRef: input.remoteRef ?? null,
      }),
    );
  }

  async reserve(input: UpsertProjectSyncMappingInput & { ownerToken: string }): Promise<{ acquired: boolean; localId: string | null }> {
    return runSerializedRepositoryWrite(this.repo, () => this.reserveOwned(input));
  }

  private async reserveOwned(input: UpsertProjectSyncMappingInput & { ownerToken: string }): Promise<{ acquired: boolean; localId: string | null }> {
    await this.repo
      .createQueryBuilder()
      .insert()
      .values({
        projectId: input.projectId,
        entityType: input.entityType,
        harnessRef: input.harnessRef,
        localId: null,
        remoteRef: `pending:${input.ownerToken}`,
      })
      .orIgnore()
      .execute();
    const row = await this.findByHarnessRef(input.projectId, input.harnessRef);
    return { acquired: row?.remoteRef === `pending:${input.ownerToken}`, localId: row?.localId ?? null };
  }

  async releaseReservation(projectId: string, harnessRef: string, ownerToken: string): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, () => this.repo.delete({ projectId, harnessRef, localId: IsNull(), remoteRef: `pending:${ownerToken}` }));
  }

  async deleteByProjectId(projectId: string): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, () => this.repo.delete({ projectId }));
  }
}
