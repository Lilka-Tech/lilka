import { z } from 'zod';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

export class ProviderDtoHelper {
  static CreateProviderSchema = z.object({
    name: z.enum(ProviderName),
    baseUrl: z.url(),
    apiKey: z.string().optional(),
  });

  static UpdateProviderSchema = z.object({
    id: z.uuid(),
    name: z.enum(ProviderName).optional(),
    baseUrl: z.url().optional(),
    apiKey: z.string().optional(),
  });

  static MutationCreateProviderInput = ProviderDtoHelper.CreateProviderSchema;
  static MutationUpdateProviderInput = ProviderDtoHelper.UpdateProviderSchema;
  static MutationDeleteProviderInput = z.string();
  static QueryProviderByIdInput = z.string();
}

export type CreateProviderInput = z.infer<typeof ProviderDtoHelper.CreateProviderSchema>;
export type UpdateProviderInput = z.infer<typeof ProviderDtoHelper.UpdateProviderSchema>;

// tRPC re-exports
export const CreateProviderSchema = ProviderDtoHelper.CreateProviderSchema;
export const UpdateProviderSchema = ProviderDtoHelper.UpdateProviderSchema;
export const MutationCreateProviderInput = ProviderDtoHelper.MutationCreateProviderInput;
export const MutationUpdateProviderInput = ProviderDtoHelper.MutationUpdateProviderInput;
export const MutationDeleteProviderInput = ProviderDtoHelper.MutationDeleteProviderInput;
export const QueryProviderByIdInput = ProviderDtoHelper.QueryProviderByIdInput;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { ProviderResponseDto } from '../../inbound/response-dtos/provider.response-dto';
export const ProviderSchema = ProviderResponseDto.ProviderResponse;
export const QueryProvidersOutput = ProviderResponseDto.QueryProvidersResponse;
export const QueryProviderByIdOutput = ProviderResponseDto.QueryProviderByIdResponse;
export const MutationCreateProviderOutput = ProviderResponseDto.MutationCreateProviderResponse;
export const MutationUpdateProviderOutput = ProviderResponseDto.MutationUpdateProviderResponse;
export const MutationDeleteProviderOutput = ProviderResponseDto.MutationDeleteProviderResponse;
export type ProviderDto = z.infer<typeof ProviderResponseDto.ProviderResponse>;
