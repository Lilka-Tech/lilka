import { z } from 'zod';
import { ModelType } from '@/server/shared/domain/enums/model-type.enum';

export class ModelDtoHelper {
  static CreateModelSchema = z.object({
    providerId: z.uuid(),
    name: z.string().min(1),
    type: z.enum(ModelType).optional(),
    supportsTools: z.boolean().optional(),
    supportsStreaming: z.boolean().optional(),
    contextWindow: z.number().optional(),
  });

  static UpdateModelSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    type: z.enum(ModelType).optional(),
  });

  static ModelSchema = z.object({
    id: z.uuid(),
    name: z.string(),
    supportsTools: z.boolean(),
    supportsStreaming: z.boolean(),
    contextWindow: z.number().nullable().optional(),
    provider: z
      .object({
        id: z.string(),
        name: z.string(),
      })
      .nullable()
      .optional(),
    inputModalities: z.array(z.string()).nullable().optional(),
    outputModalities: z.array(z.string()).nullable().optional(),
  });

  static MutationCreateModelInput = ModelDtoHelper.CreateModelSchema;
  static MutationCreateModelOutput = ModelDtoHelper.ModelSchema;

  static MutationUpdateModelInput = ModelDtoHelper.UpdateModelSchema;
  static MutationUpdateModelOutput = ModelDtoHelper.ModelSchema;

  static MutationDeleteModelInput = z.string();
  static MutationDeleteModelOutput = z.any();

  static QueryModelsOutput = z.array(ModelDtoHelper.ModelSchema);

  static QueryModelByIdInput = z.string();
  static QueryModelByIdOutput = ModelDtoHelper.ModelSchema;

  static QueryModelsByProviderInput = z.string();
  static QueryModelsByProviderOutput = z.array(ModelDtoHelper.ModelSchema);
}

export type CreateModelInput = z.infer<typeof ModelDtoHelper.CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof ModelDtoHelper.UpdateModelSchema>;
export type ModelDto = z.infer<typeof ModelDtoHelper.ModelSchema>;
export type MutationCreateModelInput = z.infer<typeof ModelDtoHelper.MutationCreateModelInput>;
export type MutationCreateModelOutput = z.infer<typeof ModelDtoHelper.MutationCreateModelOutput>;
export type MutationUpdateModelInput = z.infer<typeof ModelDtoHelper.MutationUpdateModelInput>;
export type MutationUpdateModelOutput = z.infer<typeof ModelDtoHelper.MutationUpdateModelOutput>;
export type MutationDeleteModelInput = z.infer<typeof ModelDtoHelper.MutationDeleteModelInput>;
export type MutationDeleteModelOutput = z.infer<typeof ModelDtoHelper.MutationDeleteModelOutput>;
export type QueryModelsOutput = z.infer<typeof ModelDtoHelper.QueryModelsOutput>;
export type QueryModelByIdInput = z.infer<typeof ModelDtoHelper.QueryModelByIdInput>;
export type QueryModelByIdOutput = z.infer<typeof ModelDtoHelper.QueryModelByIdOutput>;
export type QueryModelsByProviderInput = z.infer<typeof ModelDtoHelper.QueryModelsByProviderInput>;
export type QueryModelsByProviderOutput = z.infer<
  typeof ModelDtoHelper.QueryModelsByProviderOutput
>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateModelSchema = ModelDtoHelper.CreateModelSchema;
export const ModelSchema = ModelDtoHelper.ModelSchema;
export const MutationCreateModelInput = ModelDtoHelper.MutationCreateModelInput;
export const MutationCreateModelOutput = ModelDtoHelper.MutationCreateModelOutput;
export const MutationDeleteModelInput = ModelDtoHelper.MutationDeleteModelInput;
export const MutationDeleteModelOutput = ModelDtoHelper.MutationDeleteModelOutput;
export const MutationUpdateModelInput = ModelDtoHelper.MutationUpdateModelInput;
export const MutationUpdateModelOutput = ModelDtoHelper.MutationUpdateModelOutput;
export const QueryModelByIdInput = ModelDtoHelper.QueryModelByIdInput;
export const QueryModelByIdOutput = ModelDtoHelper.QueryModelByIdOutput;
export const QueryModelsByProviderInput = ModelDtoHelper.QueryModelsByProviderInput;
export const QueryModelsByProviderOutput = ModelDtoHelper.QueryModelsByProviderOutput;
export const QueryModelsOutput = ModelDtoHelper.QueryModelsOutput;
export const UpdateModelSchema = ModelDtoHelper.UpdateModelSchema;
