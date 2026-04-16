import { env } from './lib/env';

const TRPC_URL = env.VITE_TRPC_URL || 'http://localhost:3000/trpc';

export const config = {
  trpcUrl: TRPC_URL,
} as const;

export type Config = typeof config;
