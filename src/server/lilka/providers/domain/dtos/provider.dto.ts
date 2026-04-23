import { z } from 'zod';
import { ProviderName } from '@/server/shared/enums/provider-name.enum';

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

export const CreateProviderSchema = ProviderDtoHelper.CreateProviderSchema;
export const UpdateProviderSchema = ProviderDtoHelper.UpdateProviderSchema;
export const MutationCreateProviderInput = ProviderDtoHelper.MutationCreateProviderInput;
export const MutationUpdateProviderInput = ProviderDtoHelper.MutationUpdateProviderInput;
export const MutationDeleteProviderInput = ProviderDtoHelper.MutationDeleteProviderInput;
export const QueryProviderByIdInput = ProviderDtoHelper.QueryProviderByIdInput;


export const ProviderCreateDataSchema = z.object({
  name: z.custom<ProviderName>(),
  baseUrl: z.string(),
  apiKey: z.string().optional(),
});
export type ProviderCreateData = {
  name: ProviderName;
  baseUrl: string;
  apiKey?: string;
};
export type ProviderCreatePayload = ProviderCreateData;

export type ProviderUpdateData = Partial<ProviderCreateData> & { id: string };
export type ProviderUpdatePayload = Partial<ProviderCreateData>;

export const SyncAllModelsResultSchema = z.object({
  synced: z.number(),
  failed: z.array(z.object({ provider: z.string(), error: z.string() })),
});
export type SyncAllModelsResult = z.infer<typeof SyncAllModelsResultSchema>;
