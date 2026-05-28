import { z } from 'zod';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

export class ProviderDtoHelper {
  static ProviderAuthFieldSchema = z.object({
    target: z.nativeEnum(AuthFieldTarget),
    name: z.string().min(1),
    value: z.string().min(1),
    prefix: z.string().optional(),
  });

  static CreateProviderSchema = z.object({
    name: z.string().min(1),
    baseUrl: z.url(),
    apiKey: z.string().optional(),
    authFields: z.array(ProviderDtoHelper.ProviderAuthFieldSchema).optional(),
  });

  static UpdateProviderSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    baseUrl: z.url().optional(),
    apiKey: z.string().optional(),
    authFields: z.array(ProviderDtoHelper.ProviderAuthFieldSchema).optional(),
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
  name: z.string(),
  baseUrl: z.string(),
  apiKey: z.string().optional(),
  authFields: z.array(ProviderDtoHelper.ProviderAuthFieldSchema).optional(),
});
export type ProviderCreateData = {
  name: ProviderName | string;
  baseUrl: string;
  apiKey?: string;
  authFields?: ProviderAuthFieldData[];
};
export type ProviderCreatePayload = ProviderCreateData;

export type ProviderUpdateData = Partial<ProviderCreateData> & { id: string };
export type ProviderUpdatePayload = Partial<ProviderCreateData>;

export type ProviderAuthFieldData = z.infer<typeof ProviderDtoHelper.ProviderAuthFieldSchema>;

export const SyncAllModelsResultSchema = z.object({
  synced: z.number(),
  failed: z.array(z.object({ provider: z.string(), error: z.string() })),
});
export type SyncAllModelsResult = z.infer<typeof SyncAllModelsResultSchema>;
