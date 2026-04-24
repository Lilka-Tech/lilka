import { z } from 'zod';

export class ModelResponseDto {
  static ModelResponse = z.object({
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
    pricePerMTokensIn: z.number().nullable().optional(),
    pricePerMTokensOut: z.number().nullable().optional(),
  });

  static ModelListResponse = z.array(ModelResponseDto.ModelResponse);

  static MutationCreateModelResponse = ModelResponseDto.ModelResponse;
  static MutationUpdateModelResponse = ModelResponseDto.ModelResponse;
  static MutationDeleteModelResponse = z.any();

  static QueryModelsResponse = ModelResponseDto.ModelListResponse;
  static QueryModelByIdResponse = ModelResponseDto.ModelResponse;
  static QueryModelsByProviderResponse = ModelResponseDto.ModelListResponse;
}
