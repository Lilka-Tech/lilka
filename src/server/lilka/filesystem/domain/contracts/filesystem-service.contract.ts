import type { Result } from '@/server/shared/common/result.helper';
import type { DirectoryEntry, FileStat, SearchResult } from '../services/filesystem.service';

export abstract class FilesystemServiceContract {
  abstract listDirectory(dirPath: string): Promise<Result<DirectoryEntry[]>>;
  abstract readFile(filePath: string): Promise<Result<string>>;
  abstract readFileBinary(filePath: string): Promise<Result<{ base64: string; mimeType: string }>>;
  abstract getFileStat(filePath: string): Promise<Result<FileStat>>;
  abstract writeFile(filePath: string, content: string): Promise<Result<{ success: boolean }>>;
  abstract deleteFile(filePath: string): Promise<Result<{ success: boolean }>>;
  abstract moveFile(
    sourcePath: string,
    destinationPath: string,
  ): Promise<Result<{ success: boolean }>>;
  abstract searchFiles(dirPath: string, query: string): Promise<Result<SearchResult[]>>;
}
