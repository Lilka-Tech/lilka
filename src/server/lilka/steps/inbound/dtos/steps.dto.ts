import { z } from 'zod';
import { StepEntity, type StepStationConfig, StepStationConfigSchema } from '@/server/lilka/steps/domain/entities/step.entity';
import { STEP_KINDS, type StepKind } from '@/server/shared/constants/step-kind.constants';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { type CurationStage, CurationStageSchema } from '../../domain/curation-stage';

export const StepSchemas = createEntitySchemas(StepEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CreateStepSchema = z
  .object({
    agencyId: UuidSchema,
    curationStage: CurationStageSchema.nullable().optional(),
    agentId: UuidSchema.optional(),
    subAgencyId: UuidSchema.optional(),
    name: z.string().min(1),
    description: z.string().optional(),
    parentId: UuidSchema.optional(),
    numberOfReexecutions: z.number().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    returnStepId: UuidSchema.nullable().optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
    stepKind: z.enum(STEP_KINDS).optional(),
    stationConfig: StepStationConfigSchema.nullable().optional(),
  })
  .strict();

export const UpdateStepSchema = z
  .object({
    id: UuidSchema,
    curationStage: CurationStageSchema.nullable().optional(),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    parentId: UuidSchema.nullable().optional(),
    numberOfReexecutions: z.number().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).optional(),
    returnStepId: UuidSchema.nullable().optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
    stepKind: z.enum(STEP_KINDS).optional(),
    stationConfig: StepStationConfigSchema.nullable().optional(),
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
            stationConfig: StepStationConfigSchema.nullable().optional(),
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
  curationStage?: CurationStage | null;
  name: string;
  description?: string | null;
  numberOfReexecutions?: number | null;
  agencyId?: string;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  allowedNextStepIds: string[];
  returnStepId?: string | null;
  stepKind?: StepKind;
  maxRetries?: number;
  stationConfig?: StepStationConfig | null;
  parallelChildren?: StepResponse[];
  executionContext?: {
    systemPrompt?: string;
    messages?: Array<{ role: string; content: string | unknown[] }>;
    tools?: Array<{ name: string; description: string; parameters: unknown }>;
    modelConfig?: Record<string, unknown>;
    timestamp?: string;
    modelInput?: Record<string, unknown>;
    requestMetadata?: Record<string, unknown>;
  } | null;
}> = z
  .object({
    id: UuidSchema,
    name: z.string(),
    curationStage: CurationStageSchema.nullable().optional(),
    description: z.string().nullable().optional(),
    numberOfReexecutions: z.number().nullable().optional(),
    agencyId: UuidSchema.optional(),
    agentId: UuidSchema.nullable().optional(),
    subAgencyId: UuidSchema.nullable().optional(),
    parentId: UuidSchema.nullable().optional(),
    allowedNextStepIds: z.array(z.string().uuid()).default([]),
    returnStepId: UuidSchema.nullable().optional(),
    stepKind: z.enum(STEP_KINDS).optional(),
    maxRetries: z.number().optional(),
    stationConfig: StepStationConfigSchema.nullable().optional(),
    parallelChildren: z.array(z.lazy(() => StepResponseSchema)).optional(),
    executionContext: z
      .object({
        systemPrompt: z.string().optional(),
        messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(z.unknown())]) })).optional(),
        tools: z.array(z.object({ name: z.string(), description: z.string(), parameters: z.unknown() })).optional(),
        modelConfig: z.record(z.string(), z.unknown()).optional(),
        timestamp: z.string().optional(),
        modelInput: z.record(z.string(), z.unknown()).optional(),
        requestMetadata: z.record(z.string(), z.unknown()).optional(),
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
export type StepResponse = z.infer<typeof StepResponseSchema>;
export type StepListResponse = z.infer<typeof StepListResponseSchema>;
export type StepPagedListResponse = z.infer<typeof StepPagedListResponseSchema>;

export function toStepResponse(entity: StepEntity): StepResponse {
  return {
    id: entity.id,
    curationStage: entity.curationStage ?? null,
    name: entity.name,
    description: entity.description ?? null,
    numberOfReexecutions: entity.numberOfReexecutions ?? null,
    agencyId: entity.agencyId,
    agentId: entity.agentId ?? null,
    subAgencyId: entity.subAgencyId ?? null,
    parentId: entity.parentId ?? null,
    allowedNextStepIds: entity.allowedNextStepIds ?? [],
    returnStepId: entity.returnStepId ?? null,
    stepKind: entity.stepKind ?? 'normal',
    maxRetries: entity.maxRetries,
    stationConfig: entity.stationConfig ?? null,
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
