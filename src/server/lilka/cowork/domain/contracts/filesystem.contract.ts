import type { FileMeta } from '../dtos/cowork.dto';

export abstract class FilesystemContract {
  abstract listDirectory(dirPath: string): Promise<FileMeta[]>;
  abstract readFile(filePath: string): Promise<Buffer>;
  abstract stat(filePath: string): Promise<{ size: number; mtime: string; isDirectory: boolean }>;
  abstract ensureDirectory(dirPath: string): Promise<void>;
  abstract moveFile(source: string, destination: string): Promise<void>;
}
