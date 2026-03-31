import { z } from 'zod';
import { ModelType } from '../../../../common/enums/model-type.enum';

export const CreateModelSchema = z.object({
  providerId: z.uuid(),
  name: z.string().min(1),
  type: z.enum(ModelType).optional(),
  supportsTools: z.boolean().optional(),
  supportsStreaming: z.boolean().optional(),
  contextWindow: z.number().optional(),
  inputPricePerToken: z.number().optional(),
  outputPricePerToken: z.number().optional(),
});

export const UpdateModelSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  type: z.enum(ModelType).optional(),
  inputPricePerToken: z.number().optional(),
  outputPricePerToken: z.number().optional(),
});

export type CreateModelInput = z.infer<typeof CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof UpdateModelSchema>;

export const ModelSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    supportsTools: z.boolean().optional(),
    supportsStreaming: z.boolean().optional(),
    contextWindow: z.number().nullable().optional(),
    inputPricePerToken: z.number().nullable().optional(),
    outputPricePerToken: z.number().nullable().optional(),
    provider: z.any().nullable().optional(),
  })
  .passthrough();

export type ModelDto = z.infer<typeof ModelSchema>;

export const MutationCreateModelInput = CreateModelSchema;
export const MutationCreateModelOutput = ModelSchema;

export const MutationUpdateModelInput = UpdateModelSchema;
export const MutationUpdateModelOutput = ModelSchema;

export const MutationDeleteModelInput = z.string();
export const MutationDeleteModelOutput = z.any();

export const QueryModelsOutput = z.array(ModelSchema);

export const QueryModelByIdInput = z.string();
export const QueryModelByIdOutput = ModelSchema;

export const QueryModelsByProviderInput = z.string();
export const QueryModelsByProviderOutput = z.array(ModelSchema);
