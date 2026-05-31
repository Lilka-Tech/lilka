import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

export type FilesystemRestoreStatus = 'success' | 'partial' | 'failed';

export interface FilesystemRestoreFailure {
  path: string;
  message: string;
}

export interface FilesystemRestoreResult {
  operation: 'restore';
  status: FilesystemRestoreStatus;
  success: boolean;
  path: string;
  size: number;
  existedBefore: boolean;
  isDirectory: boolean;
  totalCount: number;
  restoredCount: number;
  failedCount: number;
  restoredPaths: string[];
  failures: FilesystemRestoreFailure[];
}

export abstract class LocalFilesystemContract {
  abstract listDirectory(dirPath: string): Promise<FilesystemSnapshotEntity[]>;
  abstract readFile(filePath: string): Promise<FilesystemSnapshotEntity>;
  abstract readFileBinary(filePath: string): Promise<FilesystemSnapshotEntity>;
  abstract getFileStat(filePath: string): Promise<FilesystemSnapshotEntity>;
  abstract writeFile(filePath: string, content: string): Promise<FilesystemSnapshotEntity>;
  abstract writeRawFile(filePath: string, content: Buffer): Promise<FilesystemSnapshotEntity>;
  abstract deleteFile(filePath: string): Promise<FilesystemSnapshotEntity>;
  abstract deleteDirectory(dirPath: string): Promise<FilesystemSnapshotEntity>;
  abstract createDirectory(dirPath: string): Promise<FilesystemSnapshotEntity>;
  abstract movePath(sourcePath: string, destinationPath: string): Promise<FilesystemSnapshotEntity>;
  abstract copyPath(sourcePath: string, destinationPath: string): Promise<FilesystemSnapshotEntity>;
  abstract restore(snapshots: FilesystemSnapshotEntity[]): Promise<FilesystemRestoreResult>;
}
