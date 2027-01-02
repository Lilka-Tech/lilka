import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AcpProviderEntity } from '../../domain/entities/acp-provider.entity';

export const AcpProviderSchemas = createEntitySchemas(AcpProviderEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const AcpProfileModeSchema = z.enum(['default', 'isolated', 'auth_overlay']);

export const AcpDiscoveredModelResponseSchema = z.object({
  slug: z.string(),
  name: z.string(),
  optionId: z.string(),
});

export const CreateAcpProviderSchema = z.object({
  name: z.string().trim().min(1),
  command: z.string().trim().min(1),
  args: z.array(z.string()).optional(),
  envData: z.record(z.string(), z.string()).optional(),
  registryId: z.string().regex(ACP_REGISTRY_ID_PATTERN, 'Identificador de registry ACP inválido.').optional(),
  installedVersion: z.string().optional(),
  profileMode: AcpProfileModeSchema.optional(),
  sharedHomeDir: z.string().trim().max(1024).nullable().optional(),
  authLabel: z.string().trim().max(120).nullable().optional(),
});

export const InstallFromRegistrySchema = z.object({
  registryId: z.string().regex(ACP_REGISTRY_ID_PATTERN, 'Identificador de registry ACP inválido.'),
  createNewInstance: z.boolean().optional(),
  instanceName: z.string().trim().min(1).max(120).optional(),
  profileMode: AcpProfileModeSchema.optional(),
  sharedHomeDir: z.string().trim().max(1024).optional(),
});

export const TestAcpProviderSchema = z.object({
  id: UuidSchema,
});

export const LoginAcpProviderSchema = z.object({
  id: UuidSchema,
  email: z.string().trim().max(254).optional(),
  authMethod: z.enum(['claudeai', 'console', 'sso']).optional(),
});

export const LoginAcpProviderResponseSchema = z.object({
  started: z.boolean(),
});

export const LogoutAcpProviderSchema = z.object({
  id: UuidSchema,
});

export const LogoutAcpProviderResponseSchema = z.object({
  loggedOut: z.boolean(),
});

export const CheckAcpAuthStatusSchema = z.object({
  id: UuidSchema,
});

export const AcpAuthStatusResponseSchema = z.object({
  loggedIn: z.boolean(),
  authLabel: z.string().nullable(),
  method: z.string().nullable(),
  harnessKind: z.enum(['codex', 'claude', 'opencode', 'antigravity', 'copilot', 'cursor', 'gemini', 'kiro', 'generic']),
  profileMode: AcpProfileModeSchema,
  envVarSummary: z.string(),
  managedHomeDir: z.string().nullable(),
  supportsIsolatedAccounts: z.boolean(),
  supportsAuthOverlay: z.boolean(),
  supportsCliLogin: z.boolean(),
  supportsCliLogout: z.boolean(),
  supportsAuthStatusCheck: z.boolean(),
  caveat: z.string().optional(),
  details: z.string().optional(),
});

export const AcpRegistryCatalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  repository: z.string().optional(),
  website: z.string().optional(),
  authors: z.array(z.string()).optional(),
  license: z.string().optional(),
  icon: z.string().optional(),
  featured: z.boolean(),
  distributionType: z.enum(['npx', 'binary', 'path', 'unsupported']),
  installedProviderId: z.string().optional(),
});

export const AcpRegistryCatalogResponseSchema = z.object({
  version: z.string(),
  agents: AcpRegistryCatalogEntrySchema.array(),
});

export const UpdateAcpProviderSchema = z
  .object({
    id: UuidSchema,
    preserveEnvKeys: z.array(z.string().min(1)).max(500).optional(),
  })
  .and(CreateAcpProviderSchema.partial());

export const QueryAcpProviderByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAcpProviderSchema = z.object({
  id: UuidSchema,
});

export const AcpProviderResponseSchema = AcpProviderSchemas.full.omit({ envData: true }).extend({
  args: z.array(z.string()).nullable().optional(),
  envKeys: z.array(z.string()),
  registryId: z.string().nullable().optional(),
  profileMode: AcpProfileModeSchema.nullable().optional(),
  managedHomeDir: z.string().nullable().optional(),
  sharedHomeDir: z.string().nullable().optional(),
  continuationKey: z.string().nullable().optional(),
  authLabel: z.string().nullable().optional(),
  discoveredModels: z.array(AcpDiscoveredModelResponseSchema).nullable().optional(),
  discoveredConfigOptions: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
  modelsDiscoveredAt: z.coerce.date().nullable().optional(),
  lastTestStatus: z.enum(['ok', 'error']).nullable().optional(),
  lastTestError: z.string().nullable().optional(),
  lastTestedAt: z.coerce.date().nullable().optional(),
  installedVersion: z.string().nullable().optional(),
});
export const AcpProviderListResponseSchema = z.array(AcpProviderResponseSchema);

// --- ACP Discovery schemas (moved from messages module) ---

export const DiscoverAcpOptionsSchema = z.object({
  acpCommand: z.string().min(1),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
});

export const AcpConfigOptionValueResponseSchema = z.object({
  value: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpConfigOptionResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  type: z.enum(['select', 'boolean']),
  currentValue: z.union([z.string(), z.boolean()]).nullable().optional(),
  options: AcpConfigOptionValueResponseSchema.array().optional(),
});

export const AcpSessionModeResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpSessionModeStateResponseSchema = z.object({
  currentModeId: z.string().nullable(),
  availableModes: AcpSessionModeResponseSchema.array(),
});

export const AcpAvailableCommandResponseSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputHint: z.string().nullable().optional(),
});

export const AcpDiscoveryResultResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullable().optional(),
  agentCapabilities: z.record(z.string(), z.unknown()).nullable().optional(),
  configOptions: AcpConfigOptionResponseSchema.array(),
  modes: AcpSessionModeStateResponseSchema.nullable(),
  availableCommands: AcpAvailableCommandResponseSchema.array(),
});

export const TestAcpProviderResponseSchema = AcpDiscoveryResultResponseSchema.extend({
  provider: AcpProviderResponseSchema,
});

export type CreateAcpProviderInput = z.infer<typeof CreateAcpProviderSchema>;
export type UpdateAcpProviderInput = z.infer<typeof UpdateAcpProviderSchema> &
  DeepPartial<AcpProviderEntity> & {
    id: UUID;
  };
export type QueryAcpProviderByIdInput = z.infer<typeof QueryAcpProviderByIdSchema>;
export type DeleteAcpProviderInput = z.infer<typeof DeleteAcpProviderSchema>;
export type AcpProviderResponse = z.infer<typeof AcpProviderResponseSchema>;
export type AcpProviderListResponse = z.infer<typeof AcpProviderListResponseSchema>;
export type DiscoverAcpOptionsInput = z.infer<typeof DiscoverAcpOptionsSchema>;
export type AcpDiscoveryResultResponse = z.infer<typeof AcpDiscoveryResultResponseSchema>;
export type InstallFromRegistryInput = z.infer<typeof InstallFromRegistrySchema>;
export type TestAcpProviderInput = z.infer<typeof TestAcpProviderSchema>;
export type LoginAcpProviderInput = z.infer<typeof LoginAcpProviderSchema>;
export type LogoutAcpProviderInput = z.infer<typeof LogoutAcpProviderSchema>;
export type CheckAcpAuthStatusInput = z.infer<typeof CheckAcpAuthStatusSchema>;
export type AcpAuthStatusResponse = z.infer<typeof AcpAuthStatusResponseSchema>;
export type AcpRegistryCatalogResponse = z.infer<typeof AcpRegistryCatalogResponseSchema>;
export type TestAcpProviderResponse = z.infer<typeof TestAcpProviderResponseSchema>;

// --- ACP warm session (chat surface) ---

export const EnsureAcpWarmSessionSchema = z.object({
  projectId: UuidSchema.nullable().optional(),
  conversationId: UuidSchema,
  agentId: UuidSchema,
  workspaceCwd: z.string().optional(),
});

export const AcpWarmSessionIdSchema = z.object({
  warmSessionId: UuidSchema,
});

export const SetAcpWarmSessionConfigOptionSchema = z.object({
  warmSessionId: UuidSchema,
  optionId: z.string().min(1),
  value: z.union([z.string(), z.boolean()]),
  kind: z.enum(['config', 'mode']).default('config'),
});

export const AcpWarmSessionStatusSchema = z.enum(['warming', 'ready', 'busy', 'error']);

export const AcpWarmSessionResponseSchema = z.object({
  readiness: z
    .array(
      z.object({
        resourceId: z.string(),
        kind: z.enum(['acp', 'model']),
        status: z.enum(['ready', 'unavailable']),
        checkedAt: z.number(),
        reason: z.enum(['authentication', 'quota', 'model-unavailable', 'connection']).optional(),
        quota: z.object({
          status: z.enum(['unknown', 'reported']),
          remaining: z.number().nullable().optional(),
          limit: z.number().nullable().optional(),
          used: z.number().optional(),
          freeRequestsRemaining: z.number().optional(),
          freeRequestsLimit: z.number().optional(),
          freeRequestsUsed: z.number().optional(),
          requestsRemaining: z.number().optional(),
          tokensRemaining: z.number().optional(),
          requestsReset: z.string().optional(),
          tokensReset: z.string().optional(),
        }),
      }),
    )
    .optional(),
  providerId: z.string().optional(),
  providerName: z.string().optional(),
  warmSessionId: UuidSchema,
  status: AcpWarmSessionStatusSchema,
  ok: z.boolean(),
  error: z.string().nullable().optional(),
  configOptions: AcpConfigOptionResponseSchema.array(),
  modes: AcpSessionModeStateResponseSchema.nullable(),
  availableCommands: AcpAvailableCommandResponseSchema.array(),
});

export const HeartbeatAcpWarmSessionResponseSchema = z.object({
  ok: z.boolean(),
  snapshot: AcpWarmSessionResponseSchema.nullable().optional(),
});

export const ReleaseAcpWarmSessionResponseSchema = z.object({
  ok: z.boolean(),
});

export type EnsureAcpWarmSessionInput = z.infer<typeof EnsureAcpWarmSessionSchema>;
export type AcpWarmSessionIdInput = z.infer<typeof AcpWarmSessionIdSchema>;
export type SetAcpWarmSessionConfigOptionInput = z.infer<typeof SetAcpWarmSessionConfigOptionSchema>;
export type AcpWarmSessionResponse = z.infer<typeof AcpWarmSessionResponseSchema>;

/** Public ACP metadata never includes stored environment values. */
export function toAcpProviderResponse(provider: AcpProviderEntity) {
  const { envData, ...metadata } = provider;
  let lastTestError = metadata.lastTestError;
  if (lastTestError) for (const value of Object.values(envData ?? {})) if (value) lastTestError = lastTestError.split(value).join('[REDACTED]');
  return { ...metadata, lastTestError, envKeys: Object.keys(envData ?? {}).sort() };
}
