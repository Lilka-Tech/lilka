import { env } from './lib/env';

const TRPC_URL = env.VITE_TRPC_URL || '/trpc';

export const config = {
  trpcUrl: TRPC_URL,
} as const;

export type Config = typeof config;
