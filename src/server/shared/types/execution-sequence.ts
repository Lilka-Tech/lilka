import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { UUID } from './uuid';

export const ExecutionBackendType = ['acp', 'model'] as const;
export type ExecutionBackendType = (typeof ExecutionBackendType)[number];

export type ExecutionBackendEntry = {
  type: ExecutionBackendType;
  id: UUID;
  registryId?: string;
  credentialId?: UUID;
};
export type EngineRef = { kind: ExecutionBackendType; id: UUID };

export const ExecutionBackendEntrySchema = z.object({
  type: z.enum(ExecutionBackendType),
  id: UuidSchema,
  credentialId: UuidSchema.optional(),
  registryId: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/)
    .optional(),
});

export const ExecutionSequenceSchema = z.array(ExecutionBackendEntrySchema).default([]);

export type ExecutionSequence = ExecutionBackendEntry[];

/**
 * Hydrated execution sequence entry — populated by the repository at query time.
 * `entity` contains the full ModelEntity (with provider) or AcpProviderEntity.
 * Consumer code should cast `entity` to the expected concrete type.
 */
// biome-ignore lint/suspicious/noExplicitAny: entity is hydrated as ModelEntity or AcpProviderEntity at runtime — consumer casts
export type ResolvedExecutionEntry = { type: 'acp'; id: UUID; entity: any } | { type: 'model'; id: UUID; entity: any };
