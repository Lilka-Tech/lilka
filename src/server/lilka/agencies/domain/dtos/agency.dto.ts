import { z } from 'zod';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const AgencyBaseSchema = z
  .object({
    id: UuidSchema,
    name: z.string().min(1),
    description: z.string().min(1),
    outputPath: z.string().nullable().optional(),
    outputFormat: z.enum(OutputFormat).optional(),
    parentAgencyId: UuidSchema.nullable().optional(),
    projectId: UuidSchema.nullable().optional(),
    entryStepId: UuidSchema.nullable().optional(),
    cloudEnabled: z.boolean().optional(),
    conversationProcessing: ConversationProcessingPolicySchema.nullable().optional(),
  })
  .passthrough();

export const CreateAgencySchema = AgencyBaseSchema.omit({ id: true })
  .extend({
    name: z.string().trim().min(1),
    outputFormat: z.enum(OutputFormat).optional(),
    projectId: UuidSchema.nullable().optional(),
  })
  .strip();

// Persisted legacy snapshots include entity identity and relations. Only configuration fields belong in a version.
export const AgencySnapshotSchema = CreateAgencySchema.strip();

export type AgencySnapshot = z.infer<typeof AgencySnapshotSchema>;
