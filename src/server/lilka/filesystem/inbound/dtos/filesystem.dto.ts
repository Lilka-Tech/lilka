import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

export const FilesystemSchemas = createEntitySchemas(FilesystemSnapshotEntity);

export const ListDirectorySchema = z.object({ path: z.string() });
export const ReadFileSchema = z.object({ path: z.string() });
export const GetFileStatSchema = z.object({ path: z.string() });
export const SearchFilesSchema = z.object({ path: z.string(), query: z.string() });
export const DiffFilesSchema = z.object({ pathA: z.string(), pathB: z.string() });

export const WriteFileSchema = z.object({
  path: z.string(),
  content: z.string(),
});

export const DeleteFileSchema = z.object({
  path: z.string(),
});

export const DeleteDirectorySchema = z.object({
  path: z.string(),
});

export const CreateDirectorySchema = z.object({
  path: z.string(),
});

export const MovePathSchema = z.object({
  sourcePath: z.string(),
  destinationPath: z.string(),
});

export const CopyPathSchema = z.object({
  sourcePath: z.string(),
  destinationPath: z.string(),
});

export const RestoreFilesystemStateSchema = z.object({
  snapshots: z.array(FilesystemSchemas.full.partial()),
});

export const FilesystemRestoreFailureSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const FilesystemRestoreResponseSchema = z.object({
  operation: z.literal('restore'),
  status: z.enum(['success', 'partial', 'failed']),
  success: z.boolean(),
  path: z.string(),
  size: z.number(),
  existedBefore: z.boolean(),
  isDirectory: z.boolean(),
  totalCount: z.number(),
  restoredCount: z.number(),
  failedCount: z.number(),
  restoredPaths: z.array(z.string()),
  failures: z.array(FilesystemRestoreFailureSchema),
});

export const FilesystemResponseSchema = z
  .object({
    id: z.string().optional(),
    snapshotGroupId: z.string().nullable().optional(),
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
    snapshotId: z.string().optional(),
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

export type ListDirectoryInput = z.infer<typeof ListDirectorySchema>;
export type ReadFileInput = z.infer<typeof ReadFileSchema>;
export type GetFileStatInput = z.infer<typeof GetFileStatSchema>;
export type SearchFilesInput = z.infer<typeof SearchFilesSchema>;
export type DiffFilesInput = z.infer<typeof DiffFilesSchema>;
export type WriteFileInput = z.infer<typeof WriteFileSchema>;
export type DeleteFileInput = z.infer<typeof DeleteFileSchema>;
export type DeleteDirectoryInput = z.infer<typeof DeleteDirectorySchema>;
export type CreateDirectoryInput = z.infer<typeof CreateDirectorySchema>;
export type MovePathInput = z.infer<typeof MovePathSchema>;
export type CopyPathInput = z.infer<typeof CopyPathSchema>;
export type RestoreFilesystemStateInput = z.infer<typeof RestoreFilesystemStateSchema>;
