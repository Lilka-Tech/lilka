import { z } from 'zod';

export const ListDirectorySchema = z.object({ path: z.string(), projectRoot: z.string().optional() });
export const ReadFileSchema = z.object({ path: z.string(), projectRoot: z.string().optional() });
export const GetFileStatSchema = z.object({ path: z.string(), projectRoot: z.string().optional() });
export const SearchFilesSchema = z.object({ path: z.string(), query: z.string(), projectRoot: z.string().optional() });
export const DiffFilesSchema = z.object({ pathA: z.string(), pathB: z.string(), projectRoot: z.string().optional() });

export const WriteFileSchema = z.object({
  path: z.string(),
  content: z.string(),
  createOnly: z.boolean().optional(),
  projectRoot: z.string().optional(),
});

export const WriteFileBinarySchema = z.object({
  path: z.string(),
  base64: z.string(),
  projectRoot: z.string().optional(),
});

export const DeleteFileSchema = z.object({
  path: z.string(),
  projectRoot: z.string().optional(),
});

export const DeleteDirectorySchema = z.object({
  path: z.string(),
  projectRoot: z.string().optional(),
});

export const CreateDirectorySchema = z.object({
  path: z.string(),
  projectRoot: z.string().optional(),
});

export const MovePathSchema = z.object({
  sourcePath: z.string(),
  destinationPath: z.string(),
  projectRoot: z.string().optional(),
});

export const CopyPathSchema = z.object({
  sourcePath: z.string(),
  destinationPath: z.string(),
  projectRoot: z.string().optional(),
});

// Lean shape for directory listing: the Code explorer tree only needs name/path/isDirectory
// to render and lazily expand nodes, so listing intentionally skips `stat()`-derived metadata.
export const DirectoryEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  isDirectory: z.boolean(),
});
export const DirectoryListingResponseSchema = z.array(DirectoryEntrySchema);

export const FilesystemResponseSchema = z
  .object({
    operation: z.string().nullable().optional(),
    path: z.string(),
    previousPath: z.string().nullable().optional(),
    nextPath: z.string().nullable().optional(),
    existedBefore: z.boolean().optional(),
    isDirectory: z.boolean(),
    isFile: z.boolean().optional(),
    isSymbolicLink: z.boolean().optional(),
    content: z.any().nullable().optional(),
    contentHash: z.string().nullable().optional(),
    size: z.number(),
    mtimeMs: z.number().nullable().optional(),
    name: z.string().optional(),
    extension: z.string().optional(),
    atime: z.string().optional(),
    ctime: z.string().optional(),
    birthtime: z.string().optional(),
    accessed: z.string().optional(),
    modified: z.string().optional(),
    created: z.string().optional(),
    base64: z.string().optional(),
    mimeType: z.string().optional(),
    success: z.boolean().optional(),
    filePath: z.string().optional(),
    line: z.number().optional(),
    identical: z.boolean().optional(),
    hashA: z.string().optional(),
    hashB: z.string().optional(),
    sizeA: z.number().optional(),
    sizeB: z.number().optional(),
    mode: z.number().optional(),
    uid: z.number().optional(),
    gid: z.number().optional(),
    permissions: z.string().optional(),
    stringContent: z.string().optional(),
  })
  .loose();
export const FilesystemListResponseSchema = z.array(FilesystemResponseSchema);

export type DirectoryEntry = z.infer<typeof DirectoryEntrySchema>;
export type ListDirectoryInput = z.infer<typeof ListDirectorySchema>;
export type ReadFileInput = z.infer<typeof ReadFileSchema>;
export type GetFileStatInput = z.infer<typeof GetFileStatSchema>;
export type SearchFilesInput = z.infer<typeof SearchFilesSchema>;
export type DiffFilesInput = z.infer<typeof DiffFilesSchema>;
export type WriteFileInput = z.infer<typeof WriteFileSchema>;
export type WriteFileBinaryInput = z.infer<typeof WriteFileBinarySchema>;
export type DeleteFileInput = z.infer<typeof DeleteFileSchema>;
export type DeleteDirectoryInput = z.infer<typeof DeleteDirectorySchema>;
export type CreateDirectoryInput = z.infer<typeof CreateDirectorySchema>;
export type MovePathInput = z.infer<typeof MovePathSchema>;
export type CopyPathInput = z.infer<typeof CopyPathSchema>;
