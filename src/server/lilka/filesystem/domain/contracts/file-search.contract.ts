import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

export abstract class FileSearchContract {
  abstract searchFiles(dirPath: string, query: string): Promise<FilesystemSnapshotEntity[]>;
}
