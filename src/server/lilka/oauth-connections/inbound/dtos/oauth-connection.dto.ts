import { z } from 'zod';

export const InitOAuthFlowSchema = z.string().min(1);

export const DisconnectOAuthSchema = z.uuid();

export const OAuthConnectionResponseSchema = z.object({
  id: z.string(),
  providerName: z.string(),
  displayName: z.string(),
  userEmail: z.string().nullable(),
  userName: z.string().nullable(),
  status: z.enum(['connected', 'expired', 'requires_reauth', 'subscription_unavailable', 'runtime_error']),
  credentialSource: z.enum(['encrypted_tokens', 'official_local_runtime']),
  createdAt: z.string(),
});

export const OAuthConnectionListSchema = z.array(OAuthConnectionResponseSchema);

export const InitOAuthFlowResponseSchema = z.object({ authUrl: z.string().nullable(), externalBrowserOpened: z.boolean() });

export const CompleteOAuthFlowSchema = z.string().min(1);

export const CompleteOAuthFlowResponseSchema = z.object({
  email: z.string().nullable(),
  models: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const OAuthSupportedProvidersSchema = z.array(z.object({ name: z.string(), displayName: z.string() }));

export type OAuthConnectionResponse = z.infer<typeof OAuthConnectionResponseSchema>;
