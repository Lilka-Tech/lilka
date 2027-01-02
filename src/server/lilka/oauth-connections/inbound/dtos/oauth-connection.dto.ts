import { z } from 'zod';

export const InitOAuthFlowInputObjectSchema = z.object({
  providerName: z.string().min(1),
  mode: z.enum(['add', 'replace']).optional(),
  replaceConnectionId: z.uuid().optional(),
  label: z.string().trim().max(100).optional(),
});

export const InitOAuthFlowSchema = z.union([z.string().min(1), InitOAuthFlowInputObjectSchema]);

export const DisconnectOAuthSchema = z.uuid();

export const UpdateOAuthConnectionLabelSchema = z.object({
  connectionId: z.uuid(),
  label: z.string().trim().max(100).nullable(),
});

export const SetDefaultOAuthConnectionSchema = z.object({
  connectionId: z.uuid(),
});

export const OAuthConnectionResponseSchema = z.object({
  id: z.string(),
  providerName: z.string(),
  displayName: z.string(),
  label: z.string().nullable(),
  isDefault: z.boolean(),
  accountId: z.string().nullable(),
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
  connectionId: z.string().nullable().optional(),
  email: z.string().nullable(),
  models: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const OAuthSupportedProvidersSchema = z.array(
  z.object({
    name: z.string(),
    displayName: z.string(),
    supportsMultipleAccounts: z.boolean().optional(),
  }),
);

export type InitOAuthFlowInput = z.infer<typeof InitOAuthFlowSchema>;
export type OAuthConnectionResponse = z.infer<typeof OAuthConnectionResponseSchema>;
