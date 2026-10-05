import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';

export enum MemoryBackendKind {
  OPERATIONAL = 'operational',
  INVESTIGATIVE = 'investigative',
}

export enum MemoryStoreScopeType {
  USER = 'user',
  PROJECT = 'project',
}

export enum MemoryRuntimeStatus {
  MISSING = 'missing',
  DEGRADED = 'degraded',
  INSTALLING = 'installing',
  STOPPED = 'stopped',
  STARTING = 'starting',
  READY = 'ready',
  FAILED = 'failed',
  UPGRADING = 'upgrading',
}

export const MemoryStoreScopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(MemoryStoreScopeType.USER), id: z.string().uuid() }),
  z.object({ type: z.literal(MemoryStoreScopeType.PROJECT), id: z.string().uuid() }),
]);

export type MemoryStoreScope = z.infer<typeof MemoryStoreScopeSchema>;

export type MemoryStoreBinding = {
  backend: MemoryBackendKind;
  scope: MemoryStoreScope;
  dataDir: string;
  /** Portable Markdown authority for project stores; null for user stores. */
  wikiRoot?: string | null;
  /** How project Markdown reaches wikiRoot. The pinned provider does not yet
   * support a distinct external wiki, so this remains an explicit bridge. */
  portableWikiMode?: 'stopped-store-bridge' | 'direct-external-wiki' | null;
  runtimeVersion: string;
  status: MemoryRuntimeStatus;
  processKey: string;
};

export type ResolveMemoryStoreInput = {
  /** Server-captured actor; never projected or supplied by model arguments. */
  principalId?: string;
  backend: MemoryBackendKind;
  scope: MemoryStoreScope;
  project?: {
    id: UUID | string;
    localFolderPath?: string | null;
    portableRoot?: string | null;
    harnessRepositoryPath?: string | null;
    harnessSharingEnabled?: boolean;
  } | null;
};
