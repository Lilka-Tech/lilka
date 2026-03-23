import { z } from 'zod';

export const CreateProviderSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.string().url(),
  apiKey: z.string().optional(),
});

export const UpdateProviderSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  baseUrl: z.url().optional(),
  apiKey: z.string().optional(),
});

export type CreateProviderInput = z.infer<typeof CreateProviderSchema>;
export type UpdateProviderInput = z.infer<typeof UpdateProviderSchema>;

export const ProviderSchema = CreateProviderSchema.extend({
  id: z.uuid(),
  isEnabled: z.boolean(),
}).loose();

export type ProviderDto = z.infer<typeof ProviderSchema>;

export const MutationCreateProvider = {
  input: CreateProviderSchema,
  output: ProviderSchema,
};

export const MutationUpdateProvider = {
  input: UpdateProviderSchema,
  output: ProviderSchema,
};

export const MutationDeleteProvider = {
  input: z.string(),
  output: ProviderSchema,
};

export const QueryProviders = {
  output: z.array(ProviderSchema),
};

export const QueryProviderById = {
  input: z.string(),
  output: ProviderSchema,
};
