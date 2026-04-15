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

  static MutationCreateModelInput = ModelDtoHelper.CreateModelSchema;
  static MutationUpdateModelInput = ModelDtoHelper.UpdateModelSchema;
  static MutationDeleteModelInput = z.string();
  static QueryModelByIdInput = z.string();
  static QueryModelsByProviderInput = z.string();
}

export type CreateModelInput = z.infer<typeof ModelDtoHelper.CreateModelSchema>;
export type UpdateModelInput = z.infer<typeof ModelDtoHelper.UpdateModelSchema>;
export type MutationCreateModelInput = z.infer<typeof ModelDtoHelper.MutationCreateModelInput>;
export type MutationUpdateModelInput = z.infer<typeof ModelDtoHelper.MutationUpdateModelInput>;
export type MutationDeleteModelInput = z.infer<typeof ModelDtoHelper.MutationDeleteModelInput>;
export type QueryModelByIdInput = z.infer<typeof ModelDtoHelper.QueryModelByIdInput>;
export type QueryModelsByProviderInput = z.infer<typeof ModelDtoHelper.QueryModelsByProviderInput>;

// tRPC re-exports: expose Helper members as top-level consts
export const CreateModelSchema = ModelDtoHelper.CreateModelSchema;
export const UpdateModelSchema = ModelDtoHelper.UpdateModelSchema;
export const MutationCreateModelInput = ModelDtoHelper.MutationCreateModelInput;
export const MutationUpdateModelInput = ModelDtoHelper.MutationUpdateModelInput;
export const MutationDeleteModelInput = ModelDtoHelper.MutationDeleteModelInput;
export const QueryModelByIdInput = ModelDtoHelper.QueryModelByIdInput;
export const QueryModelsByProviderInput = ModelDtoHelper.QueryModelsByProviderInput;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { ModelResponseDto } from '../../inbound/response-dtos/model.response-dto';
export const ModelSchema = ModelResponseDto.ModelResponse;
export const QueryModelsOutput = ModelResponseDto.QueryModelsResponse;
export const QueryModelByIdOutput = ModelResponseDto.QueryModelByIdResponse;
export const QueryModelsByProviderOutput = ModelResponseDto.QueryModelsByProviderResponse;
export const MutationCreateModelOutput = ModelResponseDto.MutationCreateModelResponse;
export const MutationUpdateModelOutput = ModelResponseDto.MutationUpdateModelResponse;
export const MutationDeleteModelOutput = ModelResponseDto.MutationDeleteModelResponse;
export type ModelDto = z.infer<typeof ModelResponseDto.ModelResponse>;
export type MutationCreateModelOutput = z.infer<
  typeof ModelResponseDto.MutationCreateModelResponse
>;
export type MutationUpdateModelOutput = z.infer<
  typeof ModelResponseDto.MutationUpdateModelResponse
>;
export type MutationDeleteModelOutput = z.infer<
  typeof ModelResponseDto.MutationDeleteModelResponse
>;
export type QueryModelsOutput = z.infer<typeof ModelResponseDto.QueryModelsResponse>;
export type QueryModelByIdOutput = z.infer<typeof ModelResponseDto.QueryModelByIdResponse>;
export type QueryModelsByProviderOutput = z.infer<
  typeof ModelResponseDto.QueryModelsByProviderResponse
>;
