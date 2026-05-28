import type { DirectoryEntry } from '@/server/lilka/filesystem/domain/dtos/filesystem.dto';

/**
 * Client-side aliases for filesystem DTO shapes. Re-exported here so
 * components don't have to reach into the server folder path each time and so
 * we can swap the import surface later if we ever publish a generated client.
 */
export type EnrichedFile = Omit<DirectoryEntry, 'mtime' | 'size'> & Partial<Pick<DirectoryEntry, 'mtime' | 'size'>> & { mimeHint?: string };
