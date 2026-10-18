import { z } from 'zod';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

export const ProviderAuthFieldSchema = z.object({
  target: z.enum(AuthFieldTarget),
  name: z.string().min(1),
  value: z.string().min(1),
  prefix: z.string().optional(),
});

export const ProviderCredentialInputSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  apiKey: z.string().min(1).optional(),
});
const CredentialListSchema = z
  .array(ProviderCredentialInputSchema)
  .max(100)
  .superRefine((credentials, ctx) => {
    if (new Set(credentials.map((credential) => credential.id)).size !== credentials.length)
      ctx.addIssue({ code: 'custom', message: 'Identificadores de credencial duplicados.' });
    if (new Set(credentials.map((credential) => credential.name.toLowerCase())).size !== credentials.length)
      ctx.addIssue({ code: 'custom', message: 'Use nomes diferentes para as credenciais.' });
  });

export const CreateProviderSchema = z.object({
  name: z.string().trim().min(1),
  baseUrl: z.url(),
  apiKey: z.string().optional(),
  credentials: CredentialListSchema.optional(),
  authFields: z.array(ProviderAuthFieldSchema).optional(),
  billingMode: z.enum(ProviderBillingMode).optional(),
});

export const ProviderAuthFieldUpdateSchema = ProviderAuthFieldSchema.extend({
  value: z.string().min(1).optional(),
  preserveValueFrom: z.object({ target: z.enum(AuthFieldTarget), name: z.string().min(1) }).optional(),
}).refine((field) => Boolean(field.value || field.preserveValueFrom), 'Supply a value or an existing field reference');

export const UpdateProviderSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).optional(),
  baseUrl: z.url().optional(),
  apiKey: z.string().optional(),
  credentials: CredentialListSchema.optional(),
  authFields: z.array(ProviderAuthFieldUpdateSchema).optional(),
  billingMode: z.enum(ProviderBillingMode).optional(),
});

export const QueryProviderByIdSchema = z.uuid();
export const DeleteProviderSchema = z.uuid();
export const TestProviderSchema = z.union([z.uuid(), z.object({ id: z.uuid(), credentialId: z.uuid().optional() })]);
export type TestProviderInput = z.infer<typeof TestProviderSchema>;

export const TestProviderResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullable().optional(),
  modelCount: z.number().optional(),
});

export const ProviderAuthFieldResponseSchema = z.object({
  target: z.enum(AuthFieldTarget),
  name: z.string(),
  prefix: z.string().nullable().optional(),
  configured: z.boolean(),
});

export const ProviderResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  credentials: z.array(z.object({ id: z.uuid(), name: z.string(), configured: z.boolean() })).default([]),
  authFields: z.array(ProviderAuthFieldResponseSchema).nullable().optional(),
  configurationRequired: z.boolean(),
  billingMode: z.enum(ProviderBillingMode),
});

export const ProviderListResponseSchema = z.array(ProviderResponseSchema);
export const DeleteProviderResponseSchema = z.any();

export const SyncAllModelsResultSchema = z.object({
  synced: z.number(),
  failed: z.array(z.object({ provider: z.string(), error: z.string() })),
  syncedAt: z.string().nullable().optional(),
});

export type ProviderAuthFieldInput = z.infer<typeof ProviderAuthFieldSchema>;
export type CreateProviderInput = z.infer<typeof CreateProviderSchema>;
export type UpdateProviderInput = z.infer<typeof UpdateProviderSchema>;
export type ProviderResponse = z.infer<typeof ProviderResponseSchema>;
export type SyncAllModelsResult = z.infer<typeof SyncAllModelsResultSchema>;
export type TestProviderResponse = z.infer<typeof TestProviderResponseSchema>;

export function toProviderResponse(entity: ProviderEntity): ProviderResponse {
  return {
    id: entity.id,
    name: entity.name,
    baseUrl: entity.baseUrl,
    hasApiKey: Boolean(entity.apiKey),
    credentials: (entity.credentials ?? []).map(({ id, name, apiKey }) => ({ id, name, configured: Boolean(apiKey) })),
    configurationRequired: entity.configurationRequired,
    billingMode: entity.billingMode,
    authFields:
      entity.authFields?.map((field) => ({
        target: field.target,
        name: field.name,
        prefix: field.prefix ?? null,
        configured: Boolean(field.value),
      })) ?? null,
  };
}

export function toProviderListResponse(entities: ProviderEntity[]): ProviderResponse[] {
  return entities.map((entity) => toProviderResponse(entity));
}
