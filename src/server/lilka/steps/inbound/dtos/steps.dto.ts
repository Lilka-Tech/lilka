import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const StepSchemas = createEntitySchemas(StepEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

const StepShallowResponseSchema = StepSchemas.full;
const AgencyShallowResponseSchema = z.object({ id: UuidSchema }).passthrough();
const AgentShallowResponseSchema = z.object({ id: UuidSchema }).passthrough();

export const CreateStepSchema = StepSchemas.create;

export const UpdateStepSchema = StepSchemas.patch.extend({
  id: UuidSchema,
});

export const QueryStepByIdSchema = z.object({
  id: UuidSchema,
});

export const StepResponseSchema = StepSchemas.full.extend({
  agency: z.lazy(() => AgencyShallowResponseSchema).optional(),
  agent: z
    .lazy(() => AgentShallowResponseSchema)
    .nullable()
    .optional(),
  subAgency: z
    .lazy(() => AgencyShallowResponseSchema)
    .nullable()
    .optional(),
  returnToStep: z
    .lazy(() => StepShallowResponseSchema)
    .nullable()
    .optional(),
  parent: z
    .lazy(() => StepShallowResponseSchema)
    .nullable()
    .optional(),
  parallelChildren: z.array(z.lazy(() => StepShallowResponseSchema)).optional(),
});

export const StepListResponseSchema = z.array(StepResponseSchema);

export type CreateStepInput = z.infer<typeof CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof UpdateStepSchema>;
export type QueryStepByIdInput = z.infer<typeof QueryStepByIdSchema>;
export type StepResponse = z.infer<typeof StepResponseSchema>;
export type StepListResponse = z.infer<typeof StepListResponseSchema>;
