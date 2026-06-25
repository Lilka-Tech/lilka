import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

export abstract class FileSearchContract {
  abstract searchFiles(dirPath: string, query: string, projectRoot?: string): Promise<FilesystemEntryEntity[]>;
}
