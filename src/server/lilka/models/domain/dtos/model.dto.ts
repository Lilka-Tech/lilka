import { z } from 'zod';
import { ModelType } from '@/server/shared/enums/model-type.enum';

export class ModelDtoHelper {
  static CreateModelSchema = z.object({
    providerId: z.uuid(),
    name: z.string().min(1),
    type: z.enum(ModelType).optional(),
    supportsTools: z.boolean().optional(),
    supportsStreaming: z.boolean().optional(),
    contextWindow: z.number().optional(),
    pricePerMTokensIn: z.number().nonnegative().optional(),
    pricePerMTokensOut: z.number().nonnegative().optional(),
  });

  static UpdateModelSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    type: z.enum(ModelType).optional(),
    pricePerMTokensIn: z.number().nonnegative().nullable().optional(),
    pricePerMTokensOut: z.number().nonnegative().nullable().optional(),
  });

  static MutationCreateModelInput = ModelDtoHelper.CreateModelSchema;
  static MutationUpdateModelInput = ModelDtoHelper.UpdateModelSchema;
  static MutationDeleteModelInput = z.object({ id: z.uuid() });
  static QueryModelByIdInput = z.object({ id: z.uuid() });
  static QueryModelsByProviderInput = z.string();
}

export type CreateModelInput = z.infer<typeof ModelDtoHelper.CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof ModelDtoHelper.UpdateModelSchema>;
export type MutationCreateModelInput = z.infer<typeof ModelDtoHelper.MutationCreateModelInput>;
export type MutationUpdateModelInput = z.infer<typeof ModelDtoHelper.MutationUpdateModelInput>;
export type MutationDeleteModelInput = z.infer<typeof ModelDtoHelper.MutationDeleteModelInput>;
export type QueryModelByIdInput = z.infer<typeof ModelDtoHelper.QueryModelByIdInput>;
export type QueryModelsByProviderInput = z.infer<typeof ModelDtoHelper.QueryModelsByProviderInput>;

export const CreateModelSchema = ModelDtoHelper.CreateModelSchema;
export const UpdateModelSchema = ModelDtoHelper.UpdateModelSchema;
export const MutationCreateModelInput = ModelDtoHelper.MutationCreateModelInput;
export const MutationUpdateModelInput = ModelDtoHelper.MutationUpdateModelInput;
export const MutationDeleteModelInput = ModelDtoHelper.MutationDeleteModelInput;
export const QueryModelByIdInput = ModelDtoHelper.QueryModelByIdInput;
export const QueryModelsByProviderInput = ModelDtoHelper.QueryModelsByProviderInput;

export const ModelCapabilityPayloadSchema = z.object({
  openRouterId: z.string(),
  inputModalities: z.array(z.string()),
  outputModalities: z.array(z.string()),
});
export type ModelCapabilityPayload = z.infer<typeof ModelCapabilityPayloadSchema>;

export const ModelCreatePayloadSchema = z.object({
  providerId: z.string(),
  name: z.string(),
  supportsTools: z.boolean().optional(),
  supportsStreaming: z.boolean().optional(),
  contextWindow: z.number().optional(),
  pricePerMTokensIn: z.number().nonnegative().optional(),
  pricePerMTokensOut: z.number().nonnegative().optional(),
});
export type ModelCreatePayload = z.infer<typeof ModelCreatePayloadSchema>;

export type ModelTransactionalRepository = {
  findByProvider(providerId: string): Promise<import('../entities/model.entity').ModelEntity[]>;
  createAndSave(data: ModelCreatePayload): Promise<import('../entities/model.entity').ModelEntity>;
  deleteByIds(ids: string[]): Promise<void>;
};

export const ModelUpdatePayloadSchema = z.object({
  name: z.string().optional(),
  type: z.string().optional(),
  pricePerMTokensIn: z.number().nonnegative().nullable().optional(),
  pricePerMTokensOut: z.number().nonnegative().nullable().optional(),
});
export type ModelUpdatePayload = z.infer<typeof ModelUpdatePayloadSchema>;

export const ModelCreateDataSchema = ModelCreatePayloadSchema.extend({
  type: z.string().optional(),
});
export type ModelCreateData = z.infer<typeof ModelCreateDataSchema>;

export type ModelUpdateData = ModelUpdatePayload;

export const ModelCapabilityDataSchema = ModelCapabilityPayloadSchema;
export type ModelCapabilityData = z.infer<typeof ModelCapabilityDataSchema>;

export const ModelCapabilityUpdateSchema = ModelCapabilityDataSchema.extend({ id: z.string() });
export type ModelCapabilityUpdate = z.infer<typeof ModelCapabilityUpdateSchema>;

export const ModelSyncSummarySchema = z.object({
  created: z.number(),
  removed: z.number(),
  deduplicated: z.number(),
});
export type ModelSyncSummary = z.infer<typeof ModelSyncSummarySchema>;

export type ProviderModelIndex = {
  all: import('../entities/model.entity').ModelEntity[];
  byName: Map<string, import('../entities/model.entity').ModelEntity[]>;
};
