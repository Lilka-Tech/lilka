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

export const ModelExecutionEntrySchema = ExecutionBackendEntrySchema.extend({
  type: z.literal('model'),
}).strict();

export type ModelExecutionEntry = z.infer<typeof ModelExecutionEntrySchema>;

export const ExecutionSequenceSchema = z.array(ExecutionBackendEntrySchema).default([]);

export const ModelExecutionSequenceSchema = z.array(ModelExecutionEntrySchema).default([]);

export type ExecutionSequence = ExecutionBackendEntry[];

export const ACP_FALLBACK_UNSUPPORTED_ERROR = 'Conexões ACP não suportam fallback e devem ser o único motor do agente.';
export const ACP_CUSTOM_MODEL_UNSUPPORTED_ERROR = 'Conexões ACP não podem participar de modelos personalizados.';

export function isValidAgentExecutionSequence(sequence: readonly Pick<ExecutionBackendEntry, 'type'>[]): boolean {
  const hasAcp = sequence.some((entry) => entry.type === 'acp');
  return !hasAcp || sequence.length === 1;
}

/**
 * Hydrated execution sequence entry — populated by the repository at query time.
 * `entity` contains the full ModelEntity (with provider) or AcpProviderEntity.
 * Consumer code should cast `entity` to the expected concrete type.
 */
// biome-ignore lint/suspicious/noExplicitAny: entity is hydrated as ModelEntity or AcpProviderEntity at runtime — consumer casts
export type ResolvedExecutionEntry = { type: 'acp'; id: UUID; entity: any } | { type: 'model'; id: UUID; entity: any };
