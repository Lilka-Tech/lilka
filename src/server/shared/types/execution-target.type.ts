import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { UUID } from './uuid';

export type ExecutionTargetRef =
  | {
      kind: 'model';
      modelId: UUID;
      credentialId?: UUID | null;
    }
  | {
      kind: 'acp';
      acpProviderId: UUID;
      modelSlug?: string | null;
      acpOptions?: Record<string, unknown>;
    }
  | {
      kind: 'agent';
      agentId: UUID;
      modelSlug?: string | null;
      credentialId?: UUID | null;
    };

export const ExecutionTargetRefSchema: z.ZodType<ExecutionTargetRef> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('model'),
    modelId: UuidSchema,
    credentialId: UuidSchema.nullable().optional(),
  }),
  z.object({
    kind: z.literal('acp'),
    acpProviderId: UuidSchema,
    modelSlug: z.string().trim().min(1).max(200).nullable().optional(),
    acpOptions: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    kind: z.literal('agent'),
    agentId: UuidSchema,
    modelSlug: z.string().trim().min(1).max(200).nullable().optional(),
    credentialId: UuidSchema.nullable().optional(),
  }),
]);
