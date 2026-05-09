import type { UUID } from 'node:crypto';
import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { StepResponseSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const AgencySchemas = createEntitySchemas(AgencyEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CreateAgencySchema = AgencySchemas.create;

export const UpdateAgencySchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    AgencySchemas.patch.omit({
      id: true,
    }),
  );

export const QueryAgencyByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgencySchema = z.object({
  id: UuidSchema,
});

export const DeleteAgencyResponseSchema = z.object({
  success: z.boolean(),
});

const FullAgencySchema = AgencySchemas.full;

export const AgencyResponseSchema = AgencySchemas.full.extend({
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
