import type { CloudProjectFileEntity } from '../entities/cloud-project-file.entity';

export interface InsertInitialFileInput {
  tenantId: string;
  projectId: string;
  path: string;
  objectKey: string;
  checksum: string;
  size: number;
}

export interface UpdateFileVersionInput {
  objectKey: string;
  checksum: string;
  size: number;
}

export abstract class CloudProjectFileRepository {
  abstract listByProject(projectId: string): Promise<CloudProjectFileEntity[]>;
  abstract findByPath(projectId: string, path: string): Promise<CloudProjectFileEntity | null>;
  abstract insertInitial(input: InsertInitialFileInput): Promise<CloudProjectFileEntity>;
  abstract updateIfVersionMatches(
    projectId: string,
    path: string,
    expectedVersion: number,
    update: UpdateFileVersionInput,
  ): Promise<CloudProjectFileEntity | null>;
  abstract deleteAllByProject(projectId: string): Promise<void>;
}
