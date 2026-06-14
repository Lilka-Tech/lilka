import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

export abstract class LocalFilesystemContract {
  abstract listDirectory(dirPath: string): Promise<FilesystemEntryEntity[]>;
  abstract readFile(filePath: string): Promise<FilesystemEntryEntity>;
  abstract readFileBinary(filePath: string): Promise<FilesystemEntryEntity>;
  abstract getFileStat(filePath: string): Promise<FilesystemEntryEntity>;
  abstract writeFile(filePath: string, content: string): Promise<FilesystemEntryEntity>;
  abstract writeRawFile(filePath: string, content: Buffer): Promise<FilesystemEntryEntity>;
  abstract deleteFile(filePath: string): Promise<FilesystemEntryEntity>;
  abstract deleteDirectory(dirPath: string): Promise<FilesystemEntryEntity>;
  abstract createDirectory(dirPath: string): Promise<FilesystemEntryEntity>;
  abstract movePath(sourcePath: string, destinationPath: string): Promise<FilesystemEntryEntity>;
  abstract copyPath(sourcePath: string, destinationPath: string): Promise<FilesystemEntryEntity>;
}
