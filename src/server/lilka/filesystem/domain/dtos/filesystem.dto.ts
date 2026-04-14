import { z } from 'zod';

export class FilesystemDtoHelper {
  static ListDirectoryInput = z.string();

  static DirectoryEntrySchema = z.object({
    name: z.string(),
    isDirectory: z.boolean(),
    size: z.number(),
    mtime: z.string(),
  });

  static ListDirectoryOutput = z.array(FilesystemDtoHelper.DirectoryEntrySchema);

  static ReadFileInput = z.string();
  static ReadFileOutput = z.string();

  static FileStatInput = z.string();

  static FileStatSchema = z.object({
    size: z.number(),
    created: z.string(),
    modified: z.string(),
    accessed: z.string(),
    isDirectory: z.boolean(),
    isFile: z.boolean(),
  });

  static FileStatOutput = FilesystemDtoHelper.FileStatSchema;

  static ReadFileBinaryInput = z.string();
  static ReadFileBinaryOutput = z.object({
    base64: z.string(),
    mimeType: z.string(),
  });

  static WriteFileInput = z.object({
    path: z.string(),
    content: z.string(),
  });

  static WriteFileOutput = z.object({
    success: z.boolean(),
  });

  static DeleteFileInput = z.string();
  static DeleteFileOutput = z.object({
    success: z.boolean(),
  });

  static MoveFileInput = z.object({
    source: z.string(),
    destination: z.string(),
  });
  static MoveFileOutput = z.object({
    success: z.boolean(),
  });

  static SearchFilesInput = z.object({
    path: z.string(),
    query: z.string().min(1),
  });

  static SearchResultSchema = z.object({
    filePath: z.string(),
    line: z.number(),
    content: z.string(),
  });

  static SearchFilesOutput = z.array(FilesystemDtoHelper.SearchResultSchema);
}

export type DirectoryEntry = z.infer<typeof FilesystemDtoHelper.DirectoryEntrySchema>;
export type ListDirectoryInput = z.infer<typeof FilesystemDtoHelper.ListDirectoryInput>;
export type ListDirectoryOutput = z.infer<typeof FilesystemDtoHelper.ListDirectoryOutput>;
export type ReadFileInput = z.infer<typeof FilesystemDtoHelper.ReadFileInput>;
export type ReadFileOutput = z.infer<typeof FilesystemDtoHelper.ReadFileOutput>;
export type FileStat = z.infer<typeof FilesystemDtoHelper.FileStatSchema>;
export type FileStatInput = z.infer<typeof FilesystemDtoHelper.FileStatInput>;
export type FileStatOutput = z.infer<typeof FilesystemDtoHelper.FileStatOutput>;
export type ReadFileBinaryInput = z.infer<typeof FilesystemDtoHelper.ReadFileBinaryInput>;
export type ReadFileBinaryOutput = z.infer<typeof FilesystemDtoHelper.ReadFileBinaryOutput>;
export type WriteFileInput = z.infer<typeof FilesystemDtoHelper.WriteFileInput>;
export type WriteFileOutput = z.infer<typeof FilesystemDtoHelper.WriteFileOutput>;
export type DeleteFileInput = z.infer<typeof FilesystemDtoHelper.DeleteFileInput>;
export type DeleteFileOutput = z.infer<typeof FilesystemDtoHelper.DeleteFileOutput>;
export type MoveFileInput = z.infer<typeof FilesystemDtoHelper.MoveFileInput>;
export type MoveFileOutput = z.infer<typeof FilesystemDtoHelper.MoveFileOutput>;
export type SearchFilesInput = z.infer<typeof FilesystemDtoHelper.SearchFilesInput>;
export type SearchResult = z.infer<typeof FilesystemDtoHelper.SearchResultSchema>;
export type SearchFilesOutput = z.infer<typeof FilesystemDtoHelper.SearchFilesOutput>;


// tRPC re-exports: expose Helper members as top-level consts
export const DeleteFileInput = FilesystemDtoHelper.DeleteFileInput;
export const DeleteFileOutput = FilesystemDtoHelper.DeleteFileOutput;
export const DirectoryEntrySchema = FilesystemDtoHelper.DirectoryEntrySchema;
export const FileStatInput = FilesystemDtoHelper.FileStatInput;
export const FileStatOutput = FilesystemDtoHelper.FileStatOutput;
export const FileStatSchema = FilesystemDtoHelper.FileStatSchema;
export const ListDirectoryInput = FilesystemDtoHelper.ListDirectoryInput;
export const ListDirectoryOutput = FilesystemDtoHelper.ListDirectoryOutput;
export const MoveFileInput = FilesystemDtoHelper.MoveFileInput;
export const MoveFileOutput = FilesystemDtoHelper.MoveFileOutput;
export const ReadFileBinaryInput = FilesystemDtoHelper.ReadFileBinaryInput;
export const ReadFileBinaryOutput = FilesystemDtoHelper.ReadFileBinaryOutput;
export const ReadFileInput = FilesystemDtoHelper.ReadFileInput;
export const ReadFileOutput = FilesystemDtoHelper.ReadFileOutput;
export const SearchFilesInput = FilesystemDtoHelper.SearchFilesInput;
export const SearchFilesOutput = FilesystemDtoHelper.SearchFilesOutput;
export const SearchResultSchema = FilesystemDtoHelper.SearchResultSchema;
export const WriteFileInput = FilesystemDtoHelper.WriteFileInput;
export const WriteFileOutput = FilesystemDtoHelper.WriteFileOutput;
