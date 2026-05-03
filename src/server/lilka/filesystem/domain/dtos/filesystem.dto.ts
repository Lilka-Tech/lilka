import { z } from 'zod';

export class FilesystemDtoHelper {
  static ListDirectoryInput = z.object({ path: z.string() });
  static ReadFileInput = z.object({ path: z.string() });
  static FileStatInput = z.object({ path: z.string() });
  static ReadFileBinaryInput = z.object({ path: z.string() });

  static WriteFileInput = z.object({
    path: z.string(),
    content: z.string(),
  });

  static DeleteFileInput = z.object({ path: z.string() });
  static DeleteDirectoryInput = z.object({ path: z.string() });
  static CreateDirectoryInput = z.object({ path: z.string() });

  static MoveFileInput = z.object({
    source: z.string(),
    destination: z.string(),
  });

  static CopyPathInput = z.object({
    source: z.string(),
    destination: z.string(),
  });

  static SearchFilesInput = z.object({
    path: z.string(),
    query: z.string().min(1),
  });

  static SubscribeWorkspaceChangesInput = z.object({ path: z.string() });
}

export type ListDirectoryInput = z.infer<typeof FilesystemDtoHelper.ListDirectoryInput>;
export type ReadFileInput = z.infer<typeof FilesystemDtoHelper.ReadFileInput>;
export type FileStatInput = z.infer<typeof FilesystemDtoHelper.FileStatInput>;
export type ReadFileBinaryInput = z.infer<typeof FilesystemDtoHelper.ReadFileBinaryInput>;
export type WriteFileInput = z.infer<typeof FilesystemDtoHelper.WriteFileInput>;
export type DeleteFileInput = z.infer<typeof FilesystemDtoHelper.DeleteFileInput>;
export type DeleteDirectoryInput = z.infer<typeof FilesystemDtoHelper.DeleteDirectoryInput>;
export type CreateDirectoryInput = z.infer<typeof FilesystemDtoHelper.CreateDirectoryInput>;
export type MoveFileInput = z.infer<typeof FilesystemDtoHelper.MoveFileInput>;
export type CopyPathInput = z.infer<typeof FilesystemDtoHelper.CopyPathInput>;
export type SearchFilesInput = z.infer<typeof FilesystemDtoHelper.SearchFilesInput>;
export type SubscribeWorkspaceChangesInput = z.infer<typeof FilesystemDtoHelper.SubscribeWorkspaceChangesInput>;

export const CopyPathInput = FilesystemDtoHelper.CopyPathInput;
export const DeleteFileInput = FilesystemDtoHelper.DeleteFileInput;
export const DeleteDirectoryInput = FilesystemDtoHelper.DeleteDirectoryInput;
export const CreateDirectoryInput = FilesystemDtoHelper.CreateDirectoryInput;
export const FileStatInput = FilesystemDtoHelper.FileStatInput;
export const ListDirectoryInput = FilesystemDtoHelper.ListDirectoryInput;
export const MoveFileInput = FilesystemDtoHelper.MoveFileInput;
export const ReadFileBinaryInput = FilesystemDtoHelper.ReadFileBinaryInput;
export const ReadFileInput = FilesystemDtoHelper.ReadFileInput;
export const SearchFilesInput = FilesystemDtoHelper.SearchFilesInput;
export const SubscribeWorkspaceChangesInput = FilesystemDtoHelper.SubscribeWorkspaceChangesInput;
export const WriteFileInput = FilesystemDtoHelper.WriteFileInput;

export const DirectoryEntrySchema = z.object({
  name: z.string(),
  isDirectory: z.boolean(),
  size: z.number(),
  mtime: z.string(),
});
export type DirectoryEntry = z.infer<typeof DirectoryEntrySchema>;

export const SearchResultSchema = z.object({
  filePath: z.string(),
  line: z.number(),
  content: z.string(),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

export const FileStatSchema = z.object({
  size: z.number(),
  created: z.string(),
  modified: z.string(),
  accessed: z.string(),
  isDirectory: z.boolean(),
  isFile: z.boolean(),
});
export type FileStat = z.infer<typeof FileStatSchema>;

export const WorkspaceChangeEventSchema = z.object({
  path: z.string(),
  version: z.number(),
  eventCount: z.number(),
  changedAt: z.string(),
  changedPaths: z.array(z.string()),
});
export type WorkspaceChangeEvent = z.infer<typeof WorkspaceChangeEventSchema>;
