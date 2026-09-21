import { z } from 'zod';

export const FreeSetupDescriptionSchema = z.object({
  apiKeys: z.array(
    z.object({
      provider: z.string(),
      displayName: z.string(),
      keyCreationUrl: z.string(),
      configured: z.boolean(),
    }),
  ),
  oauth: z.array(
    z.object({
      provider: z.string(),
      displayName: z.string(),
      connected: z.boolean(),
    }),
  ),
  acps: z.array(
    z.object({
      registryId: z.string(),
      name: z.string(),
      distributionType: z.string(),
      installed: z.boolean(),
      healthy: z.boolean(),
      supportsConsoleLogin: z.boolean(),
    }),
  ),
});

export const ApplyFreeApiKeySchema = z.object({ provider: z.string().min(1), apiKey: z.string().min(1) });
export const ApplyFreeApiKeyResponseSchema = z.object({ configured: z.boolean() });

export const FreeOAuthProviderSchema = z.object({ provider: z.string().min(1) });
export const InitFreeOAuthResponseSchema = z.object({ authUrl: z.string().nullable(), externalBrowserOpened: z.boolean() });
export const CompleteFreeOAuthResponseSchema = z.object({
  email: z.string().nullable(),
  models: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const InstallFreeAcpSchema = z.object({ registryId: z.string().min(1) });
export const InstallFreeAcpResponseSchema = z.object({ id: z.string(), healthy: z.boolean(), error: z.string().nullable() });

export const LoginFreeAcpSchema = z.object({ id: z.uuid() });
export const LoginFreeAcpResponseSchema = z.object({ started: z.literal(true) });

export const LoginAllResponseSchema = z.object({
  acps: z.array(
    z.object({
      registryId: z.string(),
      installed: z.boolean(),
      healthy: z.boolean().optional(),
      installError: z.string().optional(),
      loginStarted: z.boolean(),
      loginError: z.string().optional(),
    }),
  ),
  apiKeySites: z.array(z.object({ provider: z.string(), displayName: z.string(), keyCreationUrl: z.string() })),
  oauth: z.object({ provider: z.string(), connected: z.boolean() }),
});

export type ApplyFreeApiKeyInput = z.infer<typeof ApplyFreeApiKeySchema>;
export type FreeOAuthProviderInput = z.infer<typeof FreeOAuthProviderSchema>;
export type InstallFreeAcpInput = z.infer<typeof InstallFreeAcpSchema>;
export type LoginFreeAcpInput = z.infer<typeof LoginFreeAcpSchema>;
