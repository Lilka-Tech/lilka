import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

export const FilesystemSchemas = createEntitySchemas(FilesystemSnapshotEntity);

export const ListDirectorySchema = z.object({
  path: z.string(),
});

export const ReadFileSchema = z.object({
  path: z.string(),
});

export const GetFileStatSchema = z.object({
  path: z.string(),
});

export const SearchFilesSchema = z.object({
  path: z.string(),
  query: z.string(),
});

export const DiffFilesSchema = z.object({
  pathA: z.string(),
  pathB: z.string(),
});

export const FilesystemResponseSchema = FilesystemSchemas.full;
export const FilesystemListResponseSchema = z.array(FilesystemResponseSchema);

export type ListDirectoryInput = z.infer<typeof ListDirectorySchema>;
export type ReadFileInput = z.infer<typeof ReadFileSchema>;
export type GetFileStatInput = z.infer<typeof GetFileStatSchema>;
export type SearchFilesInput = z.infer<typeof SearchFilesSchema>;
export type DiffFilesInput = z.infer<typeof DiffFilesSchema>;
