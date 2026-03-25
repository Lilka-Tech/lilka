import { z } from 'zod';

export const CreateProviderSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.url(),
  apiKey: z.string().optional(),
});

export const UpdateProviderSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  baseUrl: z.url().optional(),
  apiKey: z.string().optional(),
});

export type CreateProviderInput = z.infer<typeof CreateProviderSchema>;
export type UpdateProviderInput = z.infer<typeof UpdateProviderSchema>;

export const ProviderSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    baseUrl: z.string(),
    apiKey: z.string().nullable().optional(),
  })
  .passthrough();

export type ProviderDto = z.infer<typeof ProviderSchema>;

export const MutationCreateProviderInput = CreateProviderSchema;
export const MutationCreateProviderOutput = ProviderSchema;

export const MutationUpdateProviderInput = UpdateProviderSchema;
export const MutationUpdateProviderOutput = ProviderSchema;

export const MutationDeleteProviderInput = z.string();
export const MutationDeleteProviderOutput = z.any();

export const QueryProvidersOutput = z.array(ProviderSchema);

export const QueryProviderByIdInput = z.string();
export const QueryProviderByIdOutput = ProviderSchema;
