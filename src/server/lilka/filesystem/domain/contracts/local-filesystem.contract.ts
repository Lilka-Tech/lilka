import { FilesystemDirectoryEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-directory-entry.entity';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

export abstract class LocalFilesystemContract {
  abstract listDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemDirectoryEntryEntity[]>;
  abstract readFile(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract readFileBinary(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract getFileStat(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract writeFile(filePath: string, content: string, projectRoot?: string, createOnly?: boolean): Promise<FilesystemEntryEntity>;
  abstract writeRawFile(filePath: string, content: Buffer, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract deleteFile(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract deleteDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract createDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract movePath(sourcePath: string, destinationPath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
  abstract copyPath(sourcePath: string, destinationPath: string, projectRoot?: string): Promise<FilesystemEntryEntity>;
}
