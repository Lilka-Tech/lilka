import { z } from 'zod';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const AgencyBaseSchema = z
  .object({
    id: UuidSchema,
    name: z.string().min(1),
    description: z.string().min(1),
    emoji: z.string().nullable().optional(),
    outputPath: z.string().nullable().optional(),
    outputFormat: z.enum(OutputFormat).optional(),
    parentAgencyId: UuidSchema.nullable().optional(),
    projectId: UuidSchema.nullable().optional(),
    entryStepId: UuidSchema.nullable().optional(),
  })
  .passthrough();

export const CreateAgencySchema = AgencyBaseSchema.omit({ id: true })
  .extend({
    outputFormat: z.enum(OutputFormat).optional(),
    projectId: UuidSchema.nullable().optional(),
  })
  .strict();

export const AgencySnapshotSchema = CreateAgencySchema;

export type AgencySnapshot = z.infer<typeof AgencySnapshotSchema>;
