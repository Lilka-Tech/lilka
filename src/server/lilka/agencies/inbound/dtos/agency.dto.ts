import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { AgencyBaseSchema, CreateAgencySchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export { CreateAgencySchema };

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

export const AgencyStepSummarySchema = z
  .object({
    id: UuidSchema,
    agencyId: UuidSchema,
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    parentId: UuidSchema.nullable().optional(),
    name: z.string(),
    order: z.number().optional(),
  })
  .passthrough();

export const AgencyResponseSchema = AgencyBaseSchema.extend({
  parentAgency: z
    .lazy(() => FullAgencySchema)
    .nullable()
    .optional(),
  childAgencies: z.array(z.lazy(() => FullAgencySchema)).optional(),
  steps: z.array(AgencyStepSummarySchema).optional(),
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
