import { z } from 'zod';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

export class ProviderResponseDto {
  static ProviderAuthFieldResponse = z.object({
    target: z.nativeEnum(AuthFieldTarget),
    name: z.string(),
    prefix: z.string().nullable().optional(),
    configured: z.boolean(),
  });

  static ProviderResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    baseUrl: z.string(),
    hasApiKey: z.boolean(),
    authFields: z.array(ProviderResponseDto.ProviderAuthFieldResponse).nullable().optional(),
  });

  static ProviderListResponse = z.array(ProviderResponseDto.ProviderResponse);

  static MutationCreateProviderResponse = ProviderResponseDto.ProviderResponse;
  static MutationUpdateProviderResponse = ProviderResponseDto.ProviderResponse;
  static MutationDeleteProviderResponse = z.any();

  static QueryProvidersResponse = ProviderResponseDto.ProviderListResponse;
  static QueryProviderByIdResponse = ProviderResponseDto.ProviderResponse.nullable();

  static MutationSyncAllModelsResponse = z.object({
    synced: z.number(),
    failed: z.array(z.object({ provider: z.string(), error: z.string() })),
  });
}
