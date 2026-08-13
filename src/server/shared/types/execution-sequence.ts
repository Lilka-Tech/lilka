import { z } from 'zod';
import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { UUID } from './uuid';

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
export type ResolvedExecutionEntry = { type: 'acp'; id: UUID; entity: AcpProviderEntity } | { type: 'model'; id: UUID; entity: ModelEntity };
