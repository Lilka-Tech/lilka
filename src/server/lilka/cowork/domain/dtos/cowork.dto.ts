import { z } from 'zod';

export namespace CoworkDto {
  export const FileMeta = z.object({
    path: z.string(),
    name: z.string(),
    isDirectory: z.boolean(),
    size: z.number().optional(),
    mtime: z.string().optional(),
    mimeHint: z.string().optional(),
  });

  export const EnrichedFile = z.object({
    path: z.string(),
    name: z.string(),
    isDirectory: z.boolean(),
    size: z.number().optional(),
    mtime: z.string().optional(),
    mimeHint: z.string().optional(),
  });

  export const ListFolderEnrichedInput = z.object({
    path: z.string().min(1),
  });

  export const ListFolderEnrichedResponse = z.object({
    path: z.string(),
    files: z.array(EnrichedFile),
  });

  export const DiffFilesInput = z.object({
    pathA: z.string().min(1),
    pathB: z.string().min(1),
  });

  export const DiffFilesResponse = z.object({
    identical: z.boolean(),
    hashA: z.string(),
    hashB: z.string(),
    sizeA: z.number(),
    sizeB: z.number(),
  });

  export const SubscribeFolderChangesInput = z.object({
    path: z.string().min(1),
  });

  export const FolderChangeEvent = z.object({
    path: z.string(),
    version: z.number().int().nonnegative(),
    eventCount: z.number().int().positive(),
    changedAt: z.string(),
  });
}

export type ListFolderEnrichedInputType = z.infer<typeof CoworkDto.ListFolderEnrichedInput>;
export type DiffFilesInputType = z.infer<typeof CoworkDto.DiffFilesInput>;
export type SubscribeFolderChangesInputType = z.infer<typeof CoworkDto.SubscribeFolderChangesInput>;

export const ListFolderEnrichedInput = CoworkDto.ListFolderEnrichedInput;
export const DiffFilesInput = CoworkDto.DiffFilesInput;
export const SubscribeFolderChangesInput = CoworkDto.SubscribeFolderChangesInput;
export const ListFolderEnrichedResponse = CoworkDto.ListFolderEnrichedResponse;
export const DiffFilesResponse = CoworkDto.DiffFilesResponse;
export const FolderChangeEvent = CoworkDto.FolderChangeEvent;

export type FileMeta = z.infer<typeof CoworkDto.FileMeta>;
export type EnrichedFile = z.infer<typeof CoworkDto.EnrichedFile>;
export type DiffFilesResult = z.infer<typeof CoworkDto.DiffFilesResponse>;
export type FolderChangeEvent = z.infer<typeof CoworkDto.FolderChangeEvent>;

export const EnrichedFolderSchema = z.object({
  path: z.string(),
  files: z.array(CoworkDto.EnrichedFile),
});
export type EnrichedFolder = z.infer<typeof EnrichedFolderSchema>;
