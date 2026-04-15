import { z } from 'zod';

export class ProviderResponseDto {
  static ProviderResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    baseUrl: z.string(),
    apiKey: z.string().nullable().optional(),
  });

  static ProviderListResponse = z.array(ProviderResponseDto.ProviderResponse);

  static MutationCreateProviderResponse = ProviderResponseDto.ProviderResponse;
  static MutationUpdateProviderResponse = ProviderResponseDto.ProviderResponse;
  static MutationDeleteProviderResponse = z.any();

  static QueryProvidersResponse = ProviderResponseDto.ProviderListResponse;
  static QueryProviderByIdResponse = ProviderResponseDto.ProviderResponse;

  static MutationSyncAllModelsResponse = z.object({
    synced: z.number(),
    failed: z.array(z.object({ provider: z.string(), error: z.string() })),
  });
}
