import { z } from 'zod';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

const VaultProviderTypeSchema = z.enum(['1password_cli']);
export type VaultProviderType = z.infer<typeof VaultProviderTypeSchema>;

export const VaultProviderConfigSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    type: VaultProviderTypeSchema,
    enabled: z.boolean().default(true),
    label: z.string().trim().min(1).max(128).optional(),
    account: z.string().trim().min(1).max(256).optional(),
    default_vault: z.string().trim().min(1).max(256).optional(),
    binary_path: z.string().trim().min(1).max(1_024).optional(),
  })
  .passthrough();

export type VaultProviderConfig = z.infer<typeof VaultProviderConfigSchema>;

export const VaultProvidersUserConfigSchema = z
  .object({
    default_env_provider: z.string().trim().min(1).max(128).optional(),
    default_browser_provider: z.string().trim().min(1).max(128).optional(),
    providers: z.array(VaultProviderConfigSchema).max(32).default([]),
  })
  .passthrough();

export type VaultProvidersUserConfig = z.infer<typeof VaultProvidersUserConfigSchema>;

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
