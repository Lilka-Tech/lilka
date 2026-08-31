import { env } from './lib/env';

export function resolveLocalTrpcUrl(configuredUrl?: string, protocol = typeof window === 'undefined' ? undefined : window.location.protocol): string {
  if (configuredUrl) return configuredUrl;
  return protocol === 'file:' ? 'http://127.0.0.1:3000/trpc' : '/trpc';
}

const TRPC_URL = resolveLocalTrpcUrl(env.VITE_TRPC_URL);
const API_URL = env.VITE_API_URL || '/api/trpc';

export const config = {
  trpcUrl: TRPC_URL,
  apiUrl: API_URL,
} as const;

export type Config = typeof config;
