import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const StepSchemas = createEntitySchemas(StepEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

const AgencyShallowResponseSchema = z.object({ id: UuidSchema }).passthrough();
const AgentShallowResponseSchema = z.object({ id: UuidSchema }).passthrough();

export const CreateStepSchema = z.object({
  agencyId: UuidSchema,
  agentId: UuidSchema.optional(),
  subAgencyId: UuidSchema.optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  order: z.number().optional(),
  parentId: UuidSchema.optional(),
  numberOfReexecutions: z.number().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: UuidSchema.optional(),
  maxRetries: z.number().int().min(1).max(10).optional(),
});

export const UpdateStepSchema = z.object({
  id: UuidSchema,
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  order: z.number().optional(),
  agentId: UuidSchema.nullable().optional(),
  subAgencyId: UuidSchema.nullable().optional(),
  parentId: UuidSchema.nullable().optional(),
  numberOfReexecutions: z.number().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: UuidSchema.nullable().optional(),
  maxRetries: z.number().int().min(1).max(10).optional(),
});

export const QueryStepByIdSchema = UuidSchema;
export const QueryStepsByAgencySchema = UuidSchema;
export const DeleteStepSchema = UuidSchema;

export const StepResponseSchema: z.ZodType<{
  id: string;
  name: string;
  description?: string | null;
  order: number;
  numberOfReexecutions?: number | null;
  agencyId?: string;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
  parallelChildren?: unknown[];
  agency?: unknown;
  agent?: unknown;
  subAgency?: unknown;
  returnToStep?: unknown;
  parent?: unknown;
}> = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  order: z.number(),
  numberOfReexecutions: z.number().nullable().optional(),
  agencyId: z.string().optional(),
  agentId: z.string().nullable().optional(),
  subAgencyId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: z.string().nullable().optional(),
  maxRetries: z.number().optional(),
  parallelChildren: z.array(z.any()).optional(),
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
    .lazy(() => StepResponseSchema)
    .nullable()
    .optional(),
  parent: z
    .lazy(() => StepResponseSchema)
    .nullable()
    .optional(),
});

export const StepListResponseSchema = z.array(StepResponseSchema);
export const StepPagedListResponseSchema = z.object({
  data: StepListResponseSchema,
  total: z.number(),
});

export const DeleteStepResponseSchema = z.any();

export type CreateStepInput = z.infer<typeof CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof UpdateStepSchema>;
export type QueryStepByIdInput = z.infer<typeof QueryStepByIdSchema>;
export type StepResponse = z.infer<typeof StepResponseSchema>;
export type StepListResponse = z.infer<typeof StepListResponseSchema>;
export type StepPagedListResponse = z.infer<typeof StepPagedListResponseSchema>;

export function toStepResponse(entity: StepEntity): StepResponse {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description ?? null,
    order: entity.order,
    numberOfReexecutions: entity.numberOfReexecutions ?? null,
    agencyId: entity.agencyId,
    agentId: entity.agentId ?? null,
    subAgencyId: entity.subAgencyId ?? null,
    parentId: entity.parentId ?? null,
    isQualityGate: entity.isQualityGate,
    returnToStepId: entity.returnToStepId ?? null,
    maxRetries: entity.maxRetries,
    parallelChildren: entity.parallelChildren?.map((child) => toStepResponse(child)),
  };
}

export function toStepListResponse(entities: StepEntity[]): StepResponse[] {
  return entities.map((entity) => toStepResponse(entity));
}

export function toStepPagedListResponse(result: { data: StepEntity[]; total: number }): StepPagedListResponse {
  return {
    data: toStepListResponse(result.data),
    total: result.total,
  };
}
