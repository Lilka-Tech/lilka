import { z } from 'zod';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { CAPABILITY_MODEL_SLOTS } from '@/shared/models/capability-defaults.schema';
import { MODEL_INTERACTION_KINDS } from '@/shared/models/model-capabilities';

export const ModelSchemas = createEntitySchemas(ModelEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const ModelInteractionKindSchema = z.enum(MODEL_INTERACTION_KINDS);

const ModalityListSchema = z.array(z.string().trim().min(1).max(64)).max(32);
const PipelineTagSchema = z.string().trim().min(1).max(64).nullable().optional();

export const CreateModelSchema = z.object({
  providerId: UuidSchema,
  name: z.string().trim().min(1),
  interactionKind: ModelInteractionKindSchema.optional(),
  inputModalities: ModalityListSchema.optional(),
  outputModalities: ModalityListSchema.optional(),
  pipelineTag: PipelineTagSchema,
  capabilitiesManualOverride: z.boolean().optional(),
  supportsTools: z.boolean().optional(),
  supportsStreaming: z.boolean().optional(),
  contextWindow: z.number().optional(),
  pricePerMTokensIn: z.number().nonnegative().optional(),
  pricePerMTokensOut: z.number().nonnegative().optional(),
  pricePerMTokensCachedIn: z.number().nonnegative().optional(),
});

export const UpdateModelSchema = z.object({
  id: UuidSchema,
  name: z.string().trim().min(1).optional(),
  interactionKind: ModelInteractionKindSchema.optional(),
  inputModalities: ModalityListSchema.optional(),
  outputModalities: ModalityListSchema.optional(),
  pipelineTag: PipelineTagSchema,
  capabilitiesManualOverride: z.boolean().optional(),
  pricePerMTokensIn: z.number().nonnegative().nullable().optional(),
  pricePerMTokensOut: z.number().nonnegative().nullable().optional(),
  pricePerMTokensCachedIn: z.number().nonnegative().nullable().optional(),
});

export const QueryModelByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryModelsByProviderSchema = z.object({
  providerId: UuidSchema,
});

export const QueryModelsByIdsSchema = z.object({
  ids: z.array(UuidSchema),
});

export const DeleteModelSchema = z.object({
  id: UuidSchema,
});

export const SyncProviderModelsSchema = z.object({
  providerId: UuidSchema,
  remoteModelNames: z.array(z.string()),
});

export const UpdateCapabilitiesSchema = z.object({
  id: UuidSchema,
  openRouterId: z.string(),
  inputModalities: z.array(z.string()),
  outputModalities: z.array(z.string()),
});

export const EstimateCostSchema = z.object({
  id: UuidSchema,
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cachedInputTokens: z.number().nonnegative().optional(),
});
export const CostResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('local'), amountUsd: z.literal(0) }),
  z.object({
    status: z.literal('calculated'),
    amountUsd: z.number().nonnegative(),
  }),
  z.object({ status: z.literal('unavailable'), amountUsd: z.null() }),
]);
export const BulkUpdateCapabilitiesSchema = z.object({
  updates: z.array(UpdateCapabilitiesSchema),
});

const AiUsageTotalsSchema = z.object({
  calls: z.number().int().nonnegative(),
  unmeasuredCalls: z.number().int().nonnegative(),
  hookCalls: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative().nullable(),
  outputTokens: z.number().nonnegative().nullable(),
  totalTokens: z.number().nonnegative().nullable(),
  cachedInputTokens: z.number().nonnegative().nullable(),
  reasoningTokens: z.number().nonnegative().nullable(),
  costUsd: z.number().nonnegative().nullable(),
  localCalls: z.number().int().nonnegative(),
  pricedCalls: z.number().int().nonnegative(),
  unpricedCalls: z.number().int().nonnegative(),
});

export const QueryAiUsageInputSchema = z
  .object({
    projectId: z.uuid().nullable().optional(),
    scope: z.enum(['all', 'project', 'unassigned']).optional(),
    rangeDays: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .nullable()
      .optional(),
  })
  .optional();

const AiUsageProjectSchema = AiUsageTotalsSchema.extend({
  projectId: z.string().nullable(),
  projectName: z.string(),
  isHome: z.boolean(),
  modelCount: z.number().int().nonnegative(),
});

const AiUsageModelSchema = AiUsageTotalsSchema.extend({
  modelId: z.string().nullable(),
  modelName: z.string(),
});

const AiUsageProviderSchema = AiUsageTotalsSchema.extend({
  providerId: z.string().nullable(),
  providerName: z.string(),
  models: z.array(AiUsageModelSchema),
});

export const AiUsageReportSchema = AiUsageTotalsSchema.extend({
  selectedProjectId: z.string().nullable(),
  scope: z.enum(['all', 'project', 'unassigned']),
  rangeDays: z.number().int().positive().nullable(),
  projects: z.array(AiUsageProjectSchema),
  providers: z.array(AiUsageProviderSchema),
});

const ProviderResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    billingMode: z.enum(ProviderBillingMode),
  })
  .nullable()
  .optional();

export const ModelResponseSchema = ModelSchemas.full.extend({
  provider: ProviderResponseSchema,
});

export const ModelListResponseSchema = z.array(ModelResponseSchema);

export const SyncAccountModelsResultSchema = z.object({ success: z.boolean() });

export const ListLocalModelsInputSchema = z
  .object({
    slot: z.enum(CAPABILITY_MODEL_SLOTS).optional(),
  })
  .optional();

export const LocalModelStatusItemSchema = z.object({
  id: z.string(),
  engine: z.enum(['local-onnx', 'ollama']),
  modelName: z.string(),
  displayName: z.string(),
  slot: z.enum(CAPABILITY_MODEL_SLOTS),
  descriptionKey: z.string(),
  sizeLabel: z.string(),
  approximateBytes: z.number().nonnegative(),
  recommended: z.boolean(),
  dimension: z.number().int().positive().nullable(),
  languages: z.string().nullable(),
  installed: z.boolean(),
  catalogModelId: z.string().nullable(),
  isActiveDefault: z.boolean(),
  downloading: z.boolean(),
  stage: z.enum(['idle', 'installing-runtime', 'downloading', 'warming-up', 'error']),
  progress: z.number().min(0).max(100),
  receivedBytes: z.number().nonnegative(),
  totalBytes: z.number().nonnegative().nullable(),
  error: z.string().nullable(),
});

export const LocalModelsCatalogResponseSchema = z.object({
  ollamaAvailable: z.boolean(),
  models: z.array(LocalModelStatusItemSchema),
});

export const DownloadLocalModelInputSchema = z.object({
  presetId: z.string().trim().min(1),
  activateAsDefault: z.boolean().optional(),
});

export const LocalModelPresetIdInputSchema = z.object({
  presetId: z.string().trim().min(1),
});

export const CancelLocalModelResultSchema = z.object({ cancelled: z.boolean() });
export const DeleteLocalModelResultSchema = z.object({ deleted: z.boolean() });

export type CreateModelInput = z.infer<typeof CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof UpdateModelSchema>;
export type QueryModelByIdInput = z.infer<typeof QueryModelByIdSchema>;
export type QueryModelsByProviderInput = z.infer<typeof QueryModelsByProviderSchema>;
export type QueryModelsByIdsInput = z.infer<typeof QueryModelsByIdsSchema>;
export type DeleteModelInput = z.infer<typeof DeleteModelSchema>;
export type SyncProviderModelsInput = z.infer<typeof SyncProviderModelsSchema>;
export type UpdateCapabilitiesInput = z.infer<typeof UpdateCapabilitiesSchema>;
export type BulkUpdateCapabilitiesInput = z.infer<typeof BulkUpdateCapabilitiesSchema>;
export type EstimateCostInput = z.infer<typeof EstimateCostSchema>;
