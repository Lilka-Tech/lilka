import { z } from 'zod';
import { ModelType } from '../../../../common/enums/model-type.enum';

export const CreateModelSchema = z.object({
  providerId: z.uuid(),
  name: z.string().min(1),
  type: z.nativeEnum(ModelType).optional(),
  supportsTools: z.boolean().optional(),
  supportsStreaming: z.boolean().optional(),
  contextWindow: z.number().optional(),
});

export const UpdateModelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  type: z.nativeEnum(ModelType).optional(),
});

export type CreateModelInput = z.infer<typeof CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof UpdateModelSchema>;

export const ModelSchema = CreateModelSchema.extend({
  id: z.uuid(),
}).loose();

export type ModelDto = z.infer<typeof ModelSchema>;

export const MutationCreateModel = {
  input: CreateModelSchema,
  output: ModelSchema,
};

export const MutationUpdateModel = {
  input: UpdateModelSchema,
  output: ModelSchema,
};

export const MutationDeleteModel = {
  input: z.string(),
  output: ModelSchema,
};

export const QueryModels = {
  output: z.array(ModelSchema),
};

export const QueryModelById = {
  input: z.string(),
  output: ModelSchema,
};

export const QueryModelsByProvider = {
  input: z.string(),
  output: z.array(ModelSchema),
};
