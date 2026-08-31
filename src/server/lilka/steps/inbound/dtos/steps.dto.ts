import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { z } from 'zod';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { STEP_KINDS, type StepKind } from '@/server/shared/constants/step-kind.constants';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const StepSchemas = createEntitySchemas(StepEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CreateStepSchema = z
  .object({
    agencyId: UuidSchema,
    agentId: UuidSchema.optional(),
    subAgencyId: UuidSchema.optional(),
    name: z.string().min(1),
    description: z.string().optional(),
    order: z.number().optional(),
    parentId: UuidSchema.optional(),
    numberOfReexecutions: z.number().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
    stepKind: z.enum(STEP_KINDS).optional(),
  })
  .strict();

export const UpdateStepSchema = z
  .object({
    id: UuidSchema,
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    order: z.number().optional(),
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    parentId: UuidSchema.nullable().optional(),
    numberOfReexecutions: z.number().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
    stepKind: z.enum(STEP_KINDS).optional(),
    parallelAgentIds: z.array(UuidSchema).min(2).optional(),
    parallelTasks: z
      .array(
        z
          .object({
            id: UuidSchema.optional(),
            name: z.string().min(1),
            description: z.string(),
            agentId: UuidSchema,
            maxRetries: z.number().int().min(1).max(10).optional(),
          })
          .strict(),
      )
      .min(2)
      .optional(),
  })
  .strict();

export const QueryStepByIdSchema = UuidSchema;
export const QueryStepsByAgencySchema = UuidSchema;
export const DeleteStepSchema = UuidSchema;
export const MoveStepSchema = z.object({ agencyId: UuidSchema, stepId: UuidSchema, beforeStepId: UuidSchema }).strict();

export const ApplyModelConfigToAgencyAgentsSchema = z
  .object({
    agencyId: UuidSchema,
    sourceAgentId: UuidSchema,
  })
  .strict();

export const ApplyModelConfigToAgencyAgentsResponseSchema = z
  .object({
    updatedAgentIds: z.array(UuidSchema),
  })
  .strict();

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
  allowedNextStepIds: string[];
  stepKind?: StepKind;
  maxRetries?: number;
  parallelChildren?: StepResponse[];
  executionContext?: {
    systemPrompt: string;
    messages: Array<{ role: string; content: string | unknown[] }>;
    tools: Array<{ name: string; description: string; parameters: unknown }>;
    modelConfig: Record<string, unknown>;
    timestamp: string;
  } | null;
}> = z
  .object({
    id: UuidSchema,
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number(),
    numberOfReexecutions: z.number().nullable().optional(),
    agencyId: UuidSchema.optional(),
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    parentId: UuidSchema.nullable().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).default([]),
    stepKind: z.enum(STEP_KINDS).optional(),
    maxRetries: z.number().optional(),
    parallelChildren: z.array(z.lazy(() => StepResponseSchema)).optional(),
    executionContext: z
      .object({
        systemPrompt: z.string(),
        messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(z.unknown())]) })),
        tools: z.array(z.object({ name: z.string(), description: z.string(), parameters: z.unknown() })),
        modelConfig: z.record(z.string(), z.unknown()),
        timestamp: z.string(),
      })
      .nullable()
      .optional(),
  })
  .strict();

export const StepListResponseSchema = z.array(StepResponseSchema);
export const StepPagedListResponseSchema = z
  .object({
    data: StepListResponseSchema,
    total: z.number(),
  })
  .strict();

export const DeleteStepResponseSchema = z
  .object({
    affected: z.number().nullable().optional(),
    raw: z.unknown().optional(),
  })
  .strict();

export type CreateStepInput = z.infer<typeof CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof UpdateStepSchema>;
export type ApplyModelConfigToAgencyAgentsInput = z.infer<typeof ApplyModelConfigToAgencyAgentsSchema>;
export type ApplyModelConfigToAgencyAgentsResponse = z.infer<typeof ApplyModelConfigToAgencyAgentsResponseSchema>;
export type QueryStepByIdInput = z.infer<typeof QueryStepByIdSchema>;
export type MoveStepInput = z.infer<typeof MoveStepSchema>;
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
    allowedNextStepIds: entity.allowedNextStepIds ?? [],
    stepKind: entity.stepKind ?? 'normal',
    maxRetries: entity.maxRetries,
    parallelChildren: entity.parallelChildren?.map((child) => toStepResponse(child)),
    executionContext: entity.executionContext ?? null,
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
