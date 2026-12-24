// nestjs-doctor-ignore-file security/no-hardcoded-secrets
import { z } from 'zod';

export const PROJECT_SYSTEM_ONE_SETTINGS_VERSION = 1 as const;

export const ProjectSystemOneProviderSchema = z.enum(['openai-decisions', 'typesafe-systemone', 'openai-compat']);

export const ProjectSystemOneOnProviderErrorSchema = z.enum(['failOpen', 'failClosed']);

export const ProjectSystemOneSettingsSchema = z
  .object({
    version: z.literal(PROJECT_SYSTEM_ONE_SETTINGS_VERSION),
    enabled: z.boolean(),
    provider: ProjectSystemOneProviderSchema,
    baseUrl: z.string().trim().max(512).optional(),
    model: z.string().trim().min(1).max(128),
    secretName: z.string().trim().min(1).max(128),
    timeoutMs: z.number().int().min(500).max(120_000).default(15_000),
    onProviderError: ProjectSystemOneOnProviderErrorSchema.default('failOpen'),
    inputDefaults: z
      .object({
        maxMessageChars: z.number().int().min(256).max(100_000).optional(),
        includeToolSummary: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type ProjectSystemOneSettings = z.infer<typeof ProjectSystemOneSettingsSchema>;

export const DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS: ProjectSystemOneSettings = {
  version: PROJECT_SYSTEM_ONE_SETTINGS_VERSION,
  enabled: false,
  provider: 'openai-compat',
  model: 'laya-typed-decisions',
  secretName: 'SYSTEM_ONE_API_KEY',
  timeoutMs: 15_000,
  onProviderError: 'failOpen',
};

export function defaultBaseUrlForProvider(provider: ProjectSystemOneSettings['provider']): string {
  if (provider === 'openai-decisions') return 'https://api.openai.com/v1';
  if (provider === 'typesafe-systemone') return 'https://api.typesafe.ai/v1';
  return 'http://127.0.0.1:1235/v1';
}

export function resolveSystemOneEndpoint(settings: ProjectSystemOneSettings): string {
  const base = (settings.baseUrl?.trim() || defaultBaseUrlForProvider(settings.provider)).replace(/\/+$/, '');
  if (settings.provider === 'typesafe-systemone') {
    if (/\/systemone$/i.test(base)) return base;
    const versionedBase = /\/v\d+$/i.test(base) ? base : `${base}/v1`;
    return `${versionedBase}/systemone`;
  }
  if (settings.provider === 'openai-compat') {
    return /\/systemone$/i.test(base) ? base : `${base}/systemone`;
  }
  return /\/decisions$/i.test(base) ? base : `${base}/decisions`;
}
