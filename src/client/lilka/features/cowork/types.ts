import type { z } from 'zod';
import type { CoworkDto } from '@/server/lilka/cowork/domain/dtos/cowork.dto';

/**
 * Client-side aliases for the cowork router DTO shapes. Re-exported here so
 * components don't have to reach into the server folder path each time and so
 * we can swap the import surface later if we ever publish a generated client.
 */
export type EnrichedFile = z.infer<typeof CoworkDto.EnrichedFile>;
export type Classification = z.infer<typeof CoworkDto.Classification>;
export type SmartFolder = z.infer<typeof CoworkDto.SmartFolder>;
export type ListFolderEnrichedResponse = z.infer<typeof CoworkDto.ListFolderEnrichedResponse>;
export type DiffFilesResponse = z.infer<typeof CoworkDto.DiffFilesResponse>;
