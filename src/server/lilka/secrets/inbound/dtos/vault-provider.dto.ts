import { z } from 'zod';
import { VaultProviderConfigSchema, VaultProvidersUserConfigSchema } from '@/shared/vault-providers/vault-provider-config.schema';

const VaultProviderCapabilitiesSchema = z.object({
  envSecrets: z.boolean(),
  webLoginAutofill: z.boolean(),
  pushSecrets: z.boolean(),
  passwordGeneration: z.boolean(),
});

const VaultProviderAccountSchema = z.object({
  id: z.string(),
  url: z.string().optional(),
  email: z.string().optional(),
  shorthand: z.string().optional(),
});

const VaultProviderHealthSchema = z.object({
  providerId: z.string(),
  type: z.enum(['1password_cli']),
  label: z.string(),
  enabled: z.boolean(),
  status: z.enum(['ready', 'locked', 'not_installed', 'desktop_integration_disabled', 'error']),
  capabilities: VaultProviderCapabilitiesSchema,
  version: z.string().optional(),
  binaryPath: z.string().optional(),
  accounts: z.array(VaultProviderAccountSchema).optional(),
  message: z.string().optional(),
});

export const VaultProviderStatusSnapshotSchema = z.object({
  config: VaultProvidersUserConfigSchema,
  providers: z.array(VaultProviderHealthSchema),
});

export const SaveVaultProviderConfigInputSchema = z.object({
  provider: VaultProviderConfigSchema,
  setAsDefaultEnv: z.boolean().optional(),
  setAsDefaultBrowser: z.boolean().optional(),
});

export const VaultIdQuerySchema = z
  .object({
    providerId: z.string().trim().min(1).max(128).optional(),
  })
  .optional();

export const VaultItemsQuerySchema = z.object({
  providerId: z.string().trim().min(1).max(128).optional(),
  vaultId: z.string().trim().min(1).max(256).optional(),
});

export const VaultItemFieldsQuerySchema = z.object({
  providerId: z.string().trim().min(1).max(128).optional(),
  itemId: z.string().trim().min(1).max(256),
  vaultId: z.string().trim().min(1).max(256).optional(),
});

export const VaultSummaryListSchema = z.array(z.object({ id: z.string(), name: z.string() }));

export const VaultItemSummaryListSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    category: z.string(),
    vaultId: z.string(),
    vaultName: z.string(),
  }),
);

export const VaultFieldSummaryListSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    type: z.string(),
    section: z.string().optional(),
    reference: z.string().optional(),
  }),
);

export const ProjectSecretSyncStatusSchema = z.object({
  manifestPath: z.string(),
  manifestExists: z.boolean(),
  defaultProvider: z.string().optional(),
  defaultVault: z.string().optional(),
  entries: z.array(
    z.object({
      key: z.string(),
      ref: z.string().optional(),
      provider: z.string().optional(),
      required: z.boolean(),
      description: z.string().optional(),
      hasLocalValue: z.boolean(),
      status: z.enum(['synced', 'missing_local', 'unmapped_local', 'missing_mapping']),
    }),
  ),
  counts: z.object({
    total: z.number(),
    synced: z.number(),
    missingLocal: z.number(),
    unmappedLocal: z.number(),
    missingMapping: z.number(),
  }),
});

export const BindProjectSecretInputSchema = z.object({
  projectId: z.string().uuid(),
  key: z.string().trim().min(1).max(128),
  ref: z.string().trim().min(1).max(1_024),
  provider: z.string().trim().min(1).max(128).optional(),
  required: z.boolean().optional(),
  description: z.string().trim().min(1).max(500).optional(),
});

export const UnbindProjectSecretInputSchema = z.object({
  projectId: z.string().uuid(),
  key: z.string().trim().min(1).max(128),
});

export const PullProjectSecretsInputSchema = z.object({
  projectId: z.string().uuid(),
  keys: z.array(z.string().trim().min(1).max(128)).max(200).optional(),
});

export const PullProjectSecretsOutputSchema = z.object({
  pulledKeys: z.array(z.string()),
  skippedKeys: z.array(z.string()),
  envPath: z.string(),
});

export const PushProjectSecretInputSchema = z.object({
  projectId: z.string().uuid(),
  key: z.string().trim().min(1).max(128),
  providerId: z.string().trim().min(1).max(128).optional(),
  vaultId: z.string().trim().min(1).max(256),
  itemId: z.string().trim().min(1).max(256).optional(),
  itemTitle: z.string().trim().min(1).max(256).optional(),
  fieldLabel: z.string().trim().min(1).max(128).optional(),
});

export const PushProjectSecretOutputSchema = z.object({
  key: z.string(),
  reference: z.string(),
  itemId: z.string(),
  itemTitle: z.string(),
  vaultId: z.string(),
  vaultName: z.string(),
});
