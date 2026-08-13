import { z } from 'zod';
import type { UUID } from './uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const ExecutionBackendType = ['acp', 'model'] as const;
export type ExecutionBackendType = (typeof ExecutionBackendType)[number];

export type ExecutionBackendEntry = {
  type: ExecutionBackendType;
  id: UUID;
};

export const ExecutionBackendEntrySchema = z.object({
  type: z.enum(ExecutionBackendType),
  id: UuidSchema,
});

export const ExecutionSequenceSchema = z.array(ExecutionBackendEntrySchema).default([]);

export type ExecutionSequence = ExecutionBackendEntry[];

/**
 * Hydrated execution sequence entry — populated by the repository at query time.
 * `entity` contains the full ModelEntity (with provider) or AcpProviderEntity.
 */
export type ResolvedExecutionEntry =
  | { type: 'acp'; id: UUID; entity: unknown }
  | { type: 'model'; id: UUID; entity: unknown };
