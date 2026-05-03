import { z } from 'zod';

export class FilesystemResponseDto {
  static DirectoryEntryResponse = z.object({
    name: z.string(),
    isDirectory: z.boolean(),
    size: z.number(),
    mtime: z.string(),
  });

  static ListDirectoryResponse = z.array(FilesystemResponseDto.DirectoryEntryResponse);

  static FileStatResponse = z.object({
    size: z.number(),
    created: z.string(),
    modified: z.string(),
    accessed: z.string(),
    isDirectory: z.boolean(),
    isFile: z.boolean(),
  });

  static ReadFileResponse = z.string();

  static ReadFileBinaryResponse = z.object({
    base64: z.string(),
    mimeType: z.string(),
  });

  static WriteFileResponse = z.object({ success: z.boolean() });
  static DeleteFileResponse = z.object({ success: z.boolean() });
  static DeleteDirectoryResponse = z.object({ success: z.boolean() });
  static CreateDirectoryResponse = z.object({ success: z.boolean() });
  static MoveFileResponse = z.object({ success: z.boolean() });
  static CopyPathResponse = z.object({ success: z.boolean() });

  static SearchResultResponse = z.object({
    filePath: z.string(),
    line: z.number(),
    content: z.string(),
  });

  static SearchFilesResponse = z.array(FilesystemResponseDto.SearchResultResponse);

  static WorkspaceChangeEventResponse = z.object({
    path: z.string(),
    version: z.number(),
    eventCount: z.number(),
    changedAt: z.string(),
    changedPaths: z.array(z.string()),
  });
}
