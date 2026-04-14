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

  static ProviderSchema = z.object({
    id: z.uuid(),
    name: z.string(),
    baseUrl: z.string(),
    apiKey: z.string().nullable().optional(),
  });

  static MutationCreateProviderInput = this.CreateProviderSchema;
  static MutationCreateProviderOutput = this.ProviderSchema;

  static MutationUpdateProviderInput = this.UpdateProviderSchema;
  static MutationUpdateProviderOutput = this.ProviderSchema;

  static MutationDeleteProviderInput = z.string();
  static MutationDeleteProviderOutput = z.any();

  static QueryProvidersOutput = z.array(this.ProviderSchema);

  static QueryProviderByIdInput = z.string();
  static QueryProviderByIdOutput = this.ProviderSchema;
}

export type CreateProviderInput = z.infer<typeof ProviderDtoHelper.CreateProviderSchema>;
export type UpdateProviderInput = z.infer<typeof ProviderDtoHelper.UpdateProviderSchema>;
export type ProviderDto = z.infer<typeof ProviderDtoHelper.ProviderSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateProviderSchema = ProviderDtoHelper.CreateProviderSchema;
export const MutationCreateProviderInput = ProviderDtoHelper.MutationCreateProviderInput;
export const MutationCreateProviderOutput = ProviderDtoHelper.MutationCreateProviderOutput;
export const MutationDeleteProviderInput = ProviderDtoHelper.MutationDeleteProviderInput;
export const MutationDeleteProviderOutput = ProviderDtoHelper.MutationDeleteProviderOutput;
export const MutationUpdateProviderInput = ProviderDtoHelper.MutationUpdateProviderInput;
export const MutationUpdateProviderOutput = ProviderDtoHelper.MutationUpdateProviderOutput;
export const ProviderSchema = ProviderDtoHelper.ProviderSchema;
export const QueryProviderByIdInput = ProviderDtoHelper.QueryProviderByIdInput;
export const QueryProviderByIdOutput = ProviderDtoHelper.QueryProviderByIdOutput;
export const QueryProvidersOutput = ProviderDtoHelper.QueryProvidersOutput;
export const UpdateProviderSchema = ProviderDtoHelper.UpdateProviderSchema;
