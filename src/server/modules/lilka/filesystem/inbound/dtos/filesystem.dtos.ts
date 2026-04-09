import { z } from 'zod';

export const ListDirectoryInput = z.string();

export const DirectoryEntrySchema = z.object({
  name: z.string(),
  isDirectory: z.boolean(),
  size: z.number(),
  mtime: z.string(),
});

export const ListDirectoryOutput = z.array(DirectoryEntrySchema);

export type DirectoryEntry = z.infer<typeof DirectoryEntrySchema>;

export const ReadFileInput = z.string();
export const ReadFileOutput = z.string();

export const FileStatInput = z.string();

export const FileStatSchema = z.object({
  size: z.number(),
  created: z.string(),
  modified: z.string(),
  accessed: z.string(),
  isDirectory: z.boolean(),
  isFile: z.boolean(),
});

export const FileStatOutput = FileStatSchema;

export type FileStat = z.infer<typeof FileStatSchema>;

export const ReadFileBinaryInput = z.string();
export const ReadFileBinaryOutput = z.object({
  base64: z.string(),
  mimeType: z.string(),
});

export const WriteFileInput = z.object({
  path: z.string(),
  content: z.string(),
});

export const WriteFileOutput = z.object({
  success: z.boolean(),
});

export const DeleteFileInput = z.string();
export const DeleteFileOutput = z.object({
  success: z.boolean(),
});

export const MoveFileInput = z.object({
  source: z.string(),
  destination: z.string(),
});
export const MoveFileOutput = z.object({
  success: z.boolean(),
});

export const SearchFilesInput = z.object({
  path: z.string(),
  query: z.string().min(1),
});

export const SearchResultSchema = z.object({
  filePath: z.string(),
  line: z.number(),
  content: z.string(),
});

export const SearchFilesOutput = z.array(SearchResultSchema);

export type SearchResult = z.infer<typeof SearchResultSchema>;
