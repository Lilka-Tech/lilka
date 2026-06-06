import { z } from 'zod';
import type { OAuthConnectionEntity } from '../../domain/entities/oauth-connection.entity';
import { OAUTH_PROVIDER_CONFIGS, type OAuthProviderConfig } from '../../domain/config/oauth-providers.config';

export const InitOAuthFlowSchema = z.string().min(1);

export const DisconnectOAuthSchema = z.uuid();

export const OAuthConnectionResponseSchema = z.object({
  id: z.string(),
  providerName: z.string(),
  displayName: z.string(),
  userEmail: z.string().nullable(),
  userName: z.string().nullable(),
  status: z.enum(['connected', 'expired', 'requires_reauth']),
  createdAt: z.string(),
});

export const OAuthConnectionListSchema = z.array(OAuthConnectionResponseSchema);

export const InitOAuthFlowResponseSchema = z.object({ authUrl: z.string() });

export const CompleteOAuthFlowSchema = z.string().min(1);

export const CompleteOAuthFlowResponseSchema = z.object({
  email: z.string().nullable(),
  models: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const OAuthSupportedProvidersSchema = z.array(
  z.object({ name: z.string(), displayName: z.string() }),
);

export type OAuthConnectionResponse = z.infer<typeof OAuthConnectionResponseSchema>;

export function toOAuthConnectionResponse(entity: OAuthConnectionEntity): OAuthConnectionResponse {
  const configs = Object.values(OAUTH_PROVIDER_CONFIGS) as OAuthProviderConfig[];
  const config = configs.find((c) => c.name === entity.providerName);
  return {
    id: entity.id,
    providerName: entity.providerName,
    displayName: config?.displayName || entity.providerName,
    userEmail: entity.userEmail ?? null,
    userName: entity.userName ?? null,
    status: entity.status,
    createdAt: entity.createdAt.toISOString(),
  };
}
