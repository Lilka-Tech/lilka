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

  export const Classification = z.object({
    suggested: z.string(),
    confidence: z.number().min(0).max(1),
    kind: z.string().optional(),
    reason: z.string().optional(),
  });

  export const EnrichedFile = z.object({
    path: z.string(),
    name: z.string(),
    isDirectory: z.boolean(),
    size: z.number().optional(),
    mtime: z.string().optional(),
    mimeHint: z.string().optional(),
    classification: Classification.nullable(),
  });

  export const ListFolderEnrichedInput = z.object({
    path: z.string().min(1),
    classify: z.boolean().default(true),
  });

  export const ListFolderEnrichedResponse = z.object({
    path: z.string(),
    files: z.array(EnrichedFile),
    smartHint: z.string().optional(),
  });

  export const ClassifyBatchInput = z.object({
    files: z.array(FileMeta).min(1).max(50),
  });

  export const ClassifyBatchResponse = z.object({
    classifications: z.array(
      z.object({
        path: z.string(),
        classification: Classification,
      }),
    ),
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

  export const SmartFolder = z.object({
    name: z.string(),
    kind: z.string(),
    count: z.number(),
    icon: z.string().optional(),
  });

  export const SmartFoldersResponse = z.object({
    folders: z.array(SmartFolder),
  });
}

export type ListFolderEnrichedInputType = z.infer<typeof CoworkDto.ListFolderEnrichedInput>;
export type ClassifyBatchInputType = z.infer<typeof CoworkDto.ClassifyBatchInput>;
export type DiffFilesInputType = z.infer<typeof CoworkDto.DiffFilesInput>;

export const ListFolderEnrichedInput = CoworkDto.ListFolderEnrichedInput;
export const ClassifyBatchInput = CoworkDto.ClassifyBatchInput;
export const DiffFilesInput = CoworkDto.DiffFilesInput;
export const ListFolderEnrichedResponse = CoworkDto.ListFolderEnrichedResponse;
export const ClassifyBatchResponse = CoworkDto.ClassifyBatchResponse;
export const DiffFilesResponse = CoworkDto.DiffFilesResponse;
export const SmartFoldersResponse = CoworkDto.SmartFoldersResponse;
