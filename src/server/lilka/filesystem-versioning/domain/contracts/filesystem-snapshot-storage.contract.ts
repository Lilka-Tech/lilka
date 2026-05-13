import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';

export abstract class FilesystemSnapshotStorageContract {
  abstract saveSnapshots(versioning: FilesystemVersioningEntity, input: Partial<FilesystemVersioningEntity>): Promise<FilesystemVersioningEntity>;
  abstract hydrateSnapshots(versioning: FilesystemVersioningEntity): Promise<FilesystemVersioningEntity>;
  abstract hydrateSnapshotsList(versionings: FilesystemVersioningEntity[]): Promise<FilesystemVersioningEntity[]>;
}
