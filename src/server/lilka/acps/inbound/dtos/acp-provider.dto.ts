import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AcpProviderEntity } from '../../domain/entities/acp-provider.entity';

export const AcpProviderSchemas = createEntitySchemas(AcpProviderEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const CreateAcpProviderSchema = z.object({
  name: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  envData: z.record(z.string(), z.string()).optional(),
});

export const UpdateAcpProviderSchema = z
  .object({
    id: UuidSchema,
  })
  .and(CreateAcpProviderSchema.partial());

export const QueryAcpProviderByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAcpProviderSchema = z.object({
  id: UuidSchema,
});

export const AcpProviderResponseSchema = AcpProviderSchemas.full.extend({
  args: z.array(z.string()).nullable().optional(),
  envData: z.record(z.string(), z.string()).nullable().optional(),
});
export const AcpProviderListResponseSchema = z.array(AcpProviderResponseSchema);

// --- ACP Discovery schemas (moved from messages module) ---

export const DiscoverAcpOptionsSchema = z.object({
  acpCommand: z.string().min(1),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
});

export const AcpConfigOptionValueResponseSchema = z.object({
  value: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpConfigOptionResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  type: z.enum(['select', 'boolean']),
  currentValue: z.union([z.string(), z.boolean()]).nullable().optional(),
  options: AcpConfigOptionValueResponseSchema.array().optional(),
});

export const AcpSessionModeResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpSessionModeStateResponseSchema = z.object({
  currentModeId: z.string().nullable(),
  availableModes: AcpSessionModeResponseSchema.array(),
});

export const AcpDiscoveryResultResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullable().optional(),
  agentCapabilities: z.record(z.string(), z.unknown()).nullable().optional(),
  configOptions: AcpConfigOptionResponseSchema.array(),
  modes: AcpSessionModeStateResponseSchema.nullable(),
});

export type CreateAcpProviderInput = z.infer<typeof CreateAcpProviderSchema>;
export type UpdateAcpProviderInput = z.infer<typeof UpdateAcpProviderSchema> &
  DeepPartial<AcpProviderEntity> & {
    id: UUID;
  };
export type QueryAcpProviderByIdInput = z.infer<typeof QueryAcpProviderByIdSchema>;
export type DeleteAcpProviderInput = z.infer<typeof DeleteAcpProviderSchema>;
export type AcpProviderResponse = z.infer<typeof AcpProviderResponseSchema>;
export type AcpProviderListResponse = z.infer<typeof AcpProviderListResponseSchema>;
export type DiscoverAcpOptionsInput = z.infer<typeof DiscoverAcpOptionsSchema>;
export type AcpDiscoveryResultResponse = z.infer<typeof AcpDiscoveryResultResponseSchema>;
