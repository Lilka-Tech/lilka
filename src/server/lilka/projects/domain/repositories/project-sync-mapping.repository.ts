import type { HarnessRefType } from '@/server/shared/helpers/harness-ref.helper';
import type { ProjectSyncMappingEntity } from '../entities/project-sync-mapping.entity';

export type UpsertProjectSyncMappingInput = {
  projectId: string;
  entityType: HarnessRefType;
  harnessRef: string;
  localId?: string | null;
  remoteRef?: string | null;
};

export abstract class ProjectSyncMappingRepository {
  abstract findByProjectId(projectId: string): Promise<ProjectSyncMappingEntity[]>;
  abstract findByHarnessRef(projectId: string, harnessRef: string): Promise<ProjectSyncMappingEntity | null>;
  abstract findByLocalId(projectId: string, entityType: HarnessRefType, localId: string): Promise<ProjectSyncMappingEntity | null>;
  abstract upsert(input: UpsertProjectSyncMappingInput): Promise<ProjectSyncMappingEntity>;
  abstract reserve(input: UpsertProjectSyncMappingInput & { ownerToken: string }): Promise<{ acquired: boolean; localId: string | null }>;
  abstract releaseReservation(projectId: string, harnessRef: string, ownerToken: string): Promise<void>;
  abstract deleteByProjectId(projectId: string): Promise<void>;
}
