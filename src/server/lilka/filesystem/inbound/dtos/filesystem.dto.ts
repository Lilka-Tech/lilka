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

export const FilesystemResponseSchema = FilesystemSchemas.full;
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
