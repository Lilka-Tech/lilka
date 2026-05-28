import type { UUID } from 'node:crypto';
import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { StepResponseSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

const AgencyBaseSchema = z
  .object({
    id: UuidSchema,
    name: z.string().min(1),
    description: z.string().min(1),
    emoji: z.string().nullable().optional(),
    outputPath: z.string().nullable().optional(),
    outputFormat: z.enum(OutputFormat).optional(),
    parentAgencyId: UuidSchema.nullable().optional(),
  })
  .passthrough();

export const CreateAgencySchema = AgencyBaseSchema.omit({ id: true }).extend({
  outputFormat: z.enum(OutputFormat).optional(),
});

export const UpdateAgencySchema = AgencyBaseSchema.omit({ id: true }).partial().extend({
  id: UuidSchema,
});

export const QueryAgencyByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgencySchema = z.object({
  id: UuidSchema,
});

export const DeleteAgencyResponseSchema = z.object({
  success: z.boolean(),
});

const FullAgencySchema = AgencyBaseSchema;

export const AgencyResponseSchema = AgencyBaseSchema.extend({
  parentAgency: z
    .lazy(() => FullAgencySchema)
    .nullable()
    .optional(),
  childAgencies: z.array(z.lazy(() => FullAgencySchema)).optional(),
  steps: z.array(z.lazy(() => StepResponseSchema.omit({ agency: true, subAgency: true }))).optional(),
});

export const AgencyListResponseSchema = z.array(AgencyResponseSchema);

export type CreateAgencyInput = z.infer<typeof CreateAgencySchema>;

export type UpdateAgencyInput = z.infer<typeof UpdateAgencySchema> &
  DeepPartial<AgencyEntity> & {
    id: UUID;
  };

export type QueryAgencyByIdInput = z.infer<typeof QueryAgencyByIdSchema>;
export type DeleteAgencyInput = z.infer<typeof DeleteAgencySchema>;

export type AgencyResponse = z.infer<typeof AgencyResponseSchema>;
export type AgencyListResponse = z.infer<typeof AgencyListResponseSchema>;
export type DeleteAgencyResponse = z.infer<typeof DeleteAgencyResponseSchema>;
export type FullAgency = z.infer<typeof FullAgencySchema>;
